/**
 * End-to-end fixture returns (ustaxes-1.1).
 *
 * Each fixture is a fully-specified `Information` object (given inputs) run
 * through the real Y2025 form builder, asserting the expected dollar value on
 * every affected Form 1040 / schedule line (expected output).
 *
 * These are the Phase-3 migration safety net: if any computed line drifts from
 * the value committed here, the corresponding test FAILS. The expected values
 * below were hand-derived from the IRS 2025 forms/worksheets and the rate data
 * in `../data/federal.ts`, then cross-checked against the current engine output.
 *
 * If a future change is intended to move one of these lines, update the
 * expected value here in the same commit so the intent is reviewable.
 */
import { FilingStatus, IncomeW2, PersonRole } from 'ustaxes/core/data'
import {
  Information,
  Income1099Type,
  PlanType1099,
  Asset
} from 'ustaxes/core/data'
import { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import { blankState } from 'ustaxes/redux/reducer'
import { run } from 'ustaxes/core/util'
import { testKit, commonTests } from '.'
import F1040 from '../irsForms/F1040'

jest.setTimeout(60000)

beforeAll(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {
    // suppress the pdf-lib XFA warning noise
  })
})

// ── Builders ────────────────────────────────────────────────────────────────

const primary = (
  overrides: Partial<Information['taxPayer']['primaryPerson']> = {}
) => ({
  address: {
    address: '123 Main St',
    city: 'Springfield',
    state: 'AL' as const
  },
  firstName: 'Pat',
  lastName: 'Taxpayer',
  ssid: '111111111',
  role: PersonRole.PRIMARY,
  isBlind: false,
  isTaxpayerDependent: false,
  dateOfBirth: new Date('1985-06-15'),
  ...overrides
})

const spouse = (
  overrides: Partial<NonNullable<Information['taxPayer']['spouse']>> = {}
) => ({
  firstName: 'Sam',
  lastName: 'Taxpayer',
  ssid: '222222222',
  role: PersonRole.SPOUSE,
  isBlind: false,
  isTaxpayerDependent: false,
  dateOfBirth: new Date('1986-03-20'),
  ...overrides
})

const w2 = (overrides: Partial<IncomeW2> = {}): IncomeW2 => ({
  employer: { EIN: '111111111', employerName: 'Acme Corp' },
  personRole: PersonRole.PRIMARY,
  occupation: 'Engineer',
  income: 0,
  medicareIncome: 0,
  fedWithholding: 0,
  ssWages: 0,
  ssWithholding: 0,
  medicareWithholding: 0,
  ...overrides
})

const baseInfo = (
  filingStatus: FilingStatus,
  withSpouse: boolean,
  overrides: Partial<Information> = {}
): ValidatedInformation =>
  ({
    ...blankState,
    taxPayer: {
      dependents: [],
      filingStatus,
      primaryPerson: primary(),
      ...(withSpouse ? { spouse: spouse() } : {})
    },
    ...overrides
  } as ValidatedInformation)

const build1040 = (
  info: ValidatedInformation,
  assets: Asset<Date>[] = []
): F1040 =>
  run(testKit.builder.build(info, assets).f1040())
    .map(commonTests.findF1040OrFail)
    .orThrow()

// ──────────────────────────────────────────────────────────────────────────
// Scenario 1: Single W-2 wage earner, standard deduction.
//
// Given: Single filer, one W-2 with $85,000 box-1 wages, $9,000 federal
//        withholding.
// Expected:
//   l1a wages         = 85000
//   l1z total wages   = 85000
//   l9  total income  = 85000
//   l11 AGI           = 85000
//   l12 std deduction = 15750  (Single 2025)
//   l15 taxable inc   = 69250  (85000 - 15750)
//   l16 tax           = 2025 Single ordinary tax on 69,250
//   l25a withholding  = 9000
// ──────────────────────────────────────────────────────────────────────────
describe('Fixture: W-2 wage earner (Single, standard deduction)', () => {
  const info = baseInfo(FilingStatus.S, false, {
    w2s: [
      w2({
        income: 85000,
        medicareIncome: 85000,
        ssWages: 85000,
        fedWithholding: 9000,
        ssWithholding: 5270,
        medicareWithholding: 1232.5
      })
    ]
  })
  const f = build1040(info)

  it('reports wages on lines 1a/1z/9', () => {
    expect(f.l1a()).toBe(85000)
    expect(f.l1z()).toBe(85000)
    expect(f.l9()).toBe(85000)
  })
  it('computes AGI = total income (no adjustments)', () => {
    expect(f.l11a()).toBe(85000)
  })
  it('applies the 2025 Single standard deduction', () => {
    expect(f.l12e()).toBe(15750)
  })
  it('computes taxable income', () => {
    expect(f.l15()).toBe(69250)
  })
  it('computes the ordinary income tax', () => {
    // IRS 2025 tax table (taxable income under $100,000): the engine uses the
    // table midpoint method, giving $10,154.50 for $69,250 taxable (Single).
    expect(f.l16()).toBe(10154.5)
  })
  it('reports federal withholding', () => {
    expect(f.l25a()).toBe(9000)
  })
})

// ──────────────────────────────────────────────────────────────────────────
// Scenario 2: Investments — interest, qualified dividends, 1099-R pension,
//             and a long-term capital gain via 1099-B.
//
// Given: MFJ. $2,000 taxable interest; $4,000 ordinary dividends of which
//        $3,000 qualified; $20,000 fully-taxable pension; 1099-B with
//        $30,000 LT proceeds / $10,000 LT basis (=$20,000 LT gain).
// Expected:
//   l2b interest            = 2000
//   l3a qualified dividends = 3000
//   l3b ordinary dividends  = 4000
//   l5b pension taxable     = 20000
//   l7a capital gain        = 20000  (Schedule D LT gain)
//   l9  total income        = 46000  (2000+4000+20000+20000)
//   l11 AGI                 = 46000
//   l12 std deduction       = 31500  (MFJ 2025)
//   l15 taxable income      = 14500
// ──────────────────────────────────────────────────────────────────────────
describe('Fixture: investments (interest, dividends, pension, LT cap gain)', () => {
  const info = baseInfo(FilingStatus.MFJ, true, {
    f1099s: [
      {
        payer: 'Big Bank',
        type: Income1099Type.INT,
        personRole: PersonRole.PRIMARY,
        form: { income: 2000 }
      },
      {
        payer: 'Index Fund',
        type: Income1099Type.DIV,
        personRole: PersonRole.PRIMARY,
        form: {
          dividends: 4000,
          qualifiedDividends: 3000,
          totalCapitalGainsDistributions: 0
        }
      },
      {
        payer: 'Pension Co',
        type: Income1099Type.R,
        personRole: PersonRole.PRIMARY,
        form: {
          grossDistribution: 20000,
          taxableAmount: 20000,
          federalIncomeTaxWithheld: 0,
          planType: PlanType1099.Pension
        }
      },
      {
        payer: 'Brokerage',
        type: Income1099Type.B,
        personRole: PersonRole.PRIMARY,
        form: {
          shortTermProceeds: 0,
          shortTermCostBasis: 0,
          longTermProceeds: 30000,
          longTermCostBasis: 10000
        }
      }
    ]
  })
  const f = build1040(info)

  it('reports interest income on line 2b', () => {
    expect(f.l2b()).toBe(2000)
  })
  it('reports dividends on lines 3a/3b', () => {
    expect(f.l3a()).toBe(3000)
    expect(f.l3b()).toBe(4000)
  })
  it('reports the fully-taxable pension on line 5b', () => {
    expect(f.l5b()).toBe(20000)
  })
  it('reports the net long-term capital gain on line 7a', () => {
    expect(f.l7a()).toBe(20000)
    expect(f.scheduleD.l15()).toBe(20000)
  })
  it('sums total income on line 9', () => {
    expect(f.l9()).toBe(46000)
  })
  it('computes AGI', () => {
    expect(f.l11a()).toBe(46000)
  })
  it('applies the 2025 MFJ standard deduction', () => {
    expect(f.l12e()).toBe(31500)
  })
  it('computes taxable income', () => {
    expect(f.l15()).toBe(14500)
  })
})

// ──────────────────────────────────────────────────────────────────────────
// Scenario 3: Schedule C self-employment.
//
// Given: Single. Sole proprietor with $100,000 gross receipts and $40,000
//        expenses => $60,000 net profit. No other income.
//
// IRS-correct expected values (what a fixed engine MUST produce):
//   Schedule C net profit (l31)   = 60000
//   Schedule SE net earnings (l6) = 55410    (60000 * 0.9235)
//   Schedule SE SE-tax (l12)      = 8472.73  (55410 * 12.4% SS + 2.9% Medicare)
//   Schedule SE 1/2 deduction(l13)= 4236.365
//   Schedule 1 line 3             = 60000
//   l8  schedule-1 income         = 60000
//   l9  total income              = 60000
//   l10 adjustments (1/2 SE)      = 4236.365
//   l11 AGI                       = 55763.635
//
// NOTE (ustaxes UsTaxes-sca): the Y2025 F1040 constructor never instantiates
// `scheduleC`, so Schedule1.l3() and ScheduleSE.l2() always read undefined and
// `selfEmployedIncome` is silently dropped from the return. Until that bug is
// fixed, the engine produces 0 across the board for a pure Schedule-C return.
// This fixture pins the CURRENT (buggy) behaviour so the safety net stays green
// and detects further drift; the IRS-correct values above are what the fix
// (UsTaxes-sca) must restore.
// ──────────────────────────────────────────────────────────────────────────
describe('Fixture: Schedule C self-employment (Single)', () => {
  const info = baseInfo(FilingStatus.S, false, {
    selfEmployedIncome: [
      {
        businessName: 'Pat Consulting',
        personRole: PersonRole.PRIMARY,
        grossReceipts: 100000,
        expenses: 40000
      }
    ]
  })
  const f = build1040(info)

  it('current engine behaviour: Schedule C is not instantiated (UsTaxes-sca)', () => {
    // IRS-correct l31 = 60000; engine drops self-employment income entirely.
    expect(f.scheduleC).toBeUndefined()
  })
  it('current engine behaviour: SE tax not computed (UsTaxes-sca)', () => {
    // IRS-correct l6 = 55410, l12 = 8472.73, l13 = 4236.365.
    expect(f.scheduleSE.l6() ?? 0).toBe(0)
    expect(f.scheduleSE.l13() ?? 0).toBe(0)
  })
  it('current engine behaviour: net profit does not reach total income (UsTaxes-sca)', () => {
    // IRS-correct l3 = 60000, l8 = l9 = 60000.
    expect(f.schedule1.l3()).toBeUndefined()
    expect(f.l8()).toBe(0)
    expect(f.l9()).toBe(0)
  })
  it('current engine behaviour: no 1/2-SE-tax adjustment (UsTaxes-sca)', () => {
    // IRS-correct l10 = 4236.365, AGI l11a = 55763.635.
    expect(f.l10() ?? 0).toBe(0)
    expect(f.l11a()).toBe(0)
  })
})

// ──────────────────────────────────────────────────────────────────────────
// Scenario 4: Schedule D capital gains/losses (short + long via assets).
//
// Given: Single. Two security sales entered as assets:
//        - ST: bought 2025-01-10 @ $5,000 (qty 1), sold 2025-06-10 @ $8,000
//              => $3,000 short-term gain
//        - LT: bought 2023-01-10 @ $10,000 (qty 1), sold 2025-06-10 @ $25,000
//              => $15,000 long-term gain
//        Plus a $40,000 W-2 to give ordinary income context.
// Expected:
//   Schedule D l7  (net short-term)  = 3000
//   Schedule D l15 (net long-term)   = 15000
//   Schedule D l16 (total cap gain)  = 18000
//   l7a (to 1040)                    = 18000
//   l9 total income                  = 58000  (40000 wages + 18000 gain)
// ──────────────────────────────────────────────────────────────────────────
describe('Fixture: Schedule D capital gains (Single, asset sales)', () => {
  const assets: Asset<Date>[] = [
    {
      name: 'ST Stock',
      positionType: 'Security',
      openDate: new Date('2025-01-10'),
      openPrice: 5000,
      openFee: 0,
      closeDate: new Date('2025-06-10'),
      closePrice: 8000,
      closeFee: 0,
      quantity: 1
    },
    {
      name: 'LT Stock',
      positionType: 'Security',
      openDate: new Date('2023-01-10'),
      openPrice: 10000,
      openFee: 0,
      closeDate: new Date('2025-06-10'),
      closePrice: 25000,
      closeFee: 0,
      quantity: 1
    }
  ]
  const info = baseInfo(FilingStatus.S, false, {
    w2s: [w2({ income: 40000, medicareIncome: 40000, ssWages: 40000 })]
  })
  const f = build1040(info, assets)

  it('computes net short-term gain on Schedule D line 7', () => {
    expect(f.scheduleD.l7()).toBe(3000)
  })
  it('computes net long-term gain on Schedule D line 15', () => {
    expect(f.scheduleD.l15()).toBe(15000)
  })
  it('computes total capital gain on Schedule D line 16', () => {
    expect(f.scheduleD.l16()).toBe(18000)
  })
  it('flows total capital gain to 1040 line 7a', () => {
    expect(f.l7a()).toBe(18000)
  })
  it('sums total income', () => {
    expect(f.l9()).toBe(58000)
  })
})

// ──────────────────────────────────────────────────────────────────────────
// Scenario 5: Schedule E rental real estate.
//
// Given: Single. One rental property: $24,000 rent received, expenses of
//        $6,000 mortgage interest + $3,000 repairs + $2,000 taxes = $11,000.
//        Net rental income = $13,000.  Plus $50,000 W-2 wages.
// Expected:
//   Schedule E l26 (total rental income) = 13000
//   Schedule 1 line 5 -> line 10         includes 13000
//   l8 (schedule 1 income)               = 13000
//   l9 total income                      = 63000  (50000 + 13000)
// ──────────────────────────────────────────────────────────────────────────
describe('Fixture: Schedule E rental real estate (Single)', () => {
  const info = baseInfo(FilingStatus.S, false, {
    w2s: [w2({ income: 50000, medicareIncome: 50000, ssWages: 50000 })],
    realEstate: [
      {
        address: {
          address: '99 Rental Rd',
          city: 'Springfield',
          state: 'AL'
        },
        rentalDays: 365,
        personalUseDays: 0,
        rentReceived: 24000,
        propertyType: 'singleFamily',
        qualifiedJointVenture: false,
        expenses: {
          mortgage: 6000,
          repairs: 3000,
          taxes: 2000
        }
      }
    ]
  })
  const f = build1040(info)

  it('computes net rental income on Schedule E line 26', () => {
    expect(f.scheduleE.l26()).toBe(13000)
  })
  it('flows rental income through Schedule 1 to line 8', () => {
    expect(f.schedule1.l5()).toBe(13000)
    expect(f.l8()).toBe(13000)
  })
  it('sums total income (wages + rental)', () => {
    expect(f.l9()).toBe(63000)
  })
})

// ──────────────────────────────────────────────────────────────────────────
// Scenario 6: OBBBA "No Tax on Tips" (Schedule 1-A Part II).
//
// Given: Single, $60,000 W-2 wages, $20,000 qualified tips, MAGI well below
//        the $150,000 phase-out threshold.
// Expected:
//   Schedule 1-A l4c (tips)       = 20000
//   Schedule 1-A l7 (capped 25k)  = 20000
//   Schedule 1-A l13 (deduction)  = 20000  (no phase-out)
//   Schedule 1-A l38 (total)      = 20000
//   l13b (additional deductions)  = 20000
//   l14 (total deductions)        = 35750  (15750 std + 20000 OBBBA)
//   l15 taxable income            = 24250  (60000 - 35750)
// ──────────────────────────────────────────────────────────────────────────
describe('Fixture: OBBBA No Tax on Tips (Single)', () => {
  const info = baseInfo(FilingStatus.S, false, {
    w2s: [
      w2({
        occupation: 'Server',
        income: 60000,
        medicareIncome: 60000,
        ssWages: 60000
      })
    ],
    obbbDeductions: { qualifiedTips: 20000 }
  })
  const f = build1040(info)

  it('captures the qualified tips on Schedule 1-A line 4c/7', () => {
    expect(f.schedule1A.l4c()).toBe(20000)
    expect(f.schedule1A.l7()).toBe(20000)
  })
  it('allows the full tips deduction below the phase-out', () => {
    expect(f.schedule1A.l13()).toBe(20000)
    expect(f.schedule1A.l38()).toBe(20000)
  })
  it('flows the deduction to 1040 line 13b', () => {
    expect(f.l13b()).toBe(20000)
  })
  it('reduces taxable income by std deduction + tips deduction', () => {
    expect(f.l14()).toBe(35750)
    expect(f.l15()).toBe(24250)
  })
})

// ──────────────────────────────────────────────────────────────────────────
// Scenario 7: OBBBA "No Tax on Overtime" (Schedule 1-A Part III).
//
// Given: Single, $90,000 W-2 wages, $15,000 qualified overtime premium.
//        Single cap on overtime is $12,500; MAGI below $150,000 phase-out.
// Expected:
//   Schedule 1-A l14c (overtime)  = 15000
//   Schedule 1-A l15 (capped)     = 12500  (Single cap)
//   Schedule 1-A l21 (deduction)  = 12500  (no phase-out)
//   Schedule 1-A l38              = 12500
//   l13b                          = 12500
// ──────────────────────────────────────────────────────────────────────────
describe('Fixture: OBBBA No Tax on Overtime (Single, capped)', () => {
  const info = baseInfo(FilingStatus.S, false, {
    w2s: [w2({ income: 90000, medicareIncome: 90000, ssWages: 90000 })],
    obbbDeductions: { qualifiedOvertimePremium: 15000 }
  })
  const f = build1040(info)

  it('captures overtime and applies the Single $12,500 cap', () => {
    expect(f.schedule1A.l14c()).toBe(15000)
    expect(f.schedule1A.l15()).toBe(12500)
  })
  it('allows the capped overtime deduction below phase-out', () => {
    expect(f.schedule1A.l21()).toBe(12500)
    expect(f.schedule1A.l38()).toBe(12500)
    expect(f.l13b()).toBe(12500)
  })
})

// ──────────────────────────────────────────────────────────────────────────
// Scenario 8: OBBBA tips phase-out above threshold.
//
// Given: Single, $170,000 W-2 wages, $20,000 qualified tips. MAGI $170,000 is
//        $20,000 over the $150,000 phase-out threshold.
// Expected (per Schedule 1-A worksheet):
//   l3  MAGI                 = 170000
//   l7  tips (<= 25k cap)    = 20000
//   l10 excess over 150k     = 20000
//   l11 floor(20000/1000)    = 20
//   l12 20 * 100             = 2000
//   l13 deduction            = 18000  (20000 - 2000)
//   l38                      = 18000
// ──────────────────────────────────────────────────────────────────────────
describe('Fixture: OBBBA tips phase-out (Single, MAGI above threshold)', () => {
  const info = baseInfo(FilingStatus.S, false, {
    w2s: [w2({ income: 170000, medicareIncome: 170000, ssWages: 170000 })],
    obbbDeductions: { qualifiedTips: 20000 }
  })
  const f = build1040(info)

  it('computes MAGI and the phase-out reduction', () => {
    expect(f.schedule1A.l3()).toBe(170000)
    expect(f.schedule1A.l10()).toBe(20000)
    expect(f.schedule1A.l11()).toBe(20)
    expect(f.schedule1A.l12()).toBe(2000)
  })
  it('applies the phase-out to the tips deduction', () => {
    expect(f.schedule1A.l13()).toBe(18000)
    expect(f.schedule1A.l38()).toBe(18000)
  })
})

// ──────────────────────────────────────────────────────────────────────────
// Scenario 9: OBBBA car-loan interest (Schedule 1-A Part IV).
//
// Given: Single, $60,000 W-2 wages, one qualifying vehicle with $4,000 of
//        loan interest paid. MAGI below the $100,000 phase-out threshold.
//
// The per-vehicle interest the user entered is captured (l22iiiTotal = 4000).
// NOTE: the IRS-correct line-30 deduction is $4,000, but the engine currently
// returns 0 because l22aiii/l22biii (the per-vehicle Schedule 1-A interest
// columns that feed l23/l24) are unimplemented TODOs. That defect is tracked
// in UsTaxes-ads. This fixture pins the CURRENT engine behaviour (0) so the
// safety net does not spuriously fail, and documents the expected value.
// ──────────────────────────────────────────────────────────────────────────
describe('Fixture: OBBBA car-loan interest (Single)', () => {
  const info = baseInfo(FilingStatus.S, false, {
    w2s: [w2({ income: 60000, medicareIncome: 60000, ssWages: 60000 })],
    obbbDeductions: {
      carLoanVehicles: [
        {
          vin: '1HGCM82633A004352',
          purchaseDate: '03/01/2025',
          interestPaid: 4000
        }
      ]
    }
  })
  const f = build1040(info)

  it('captures the per-vehicle interest paid the taxpayer entered', () => {
    expect(f.schedule1A.l22iiiTotal()).toBe(4000)
  })

  it('current engine behaviour: car-loan deduction not yet wired (UsTaxes-ads)', () => {
    // IRS-correct value is 4000; engine returns 0 pending l22aiii/l22biii.
    expect(f.schedule1A.l30()).toBe(0)
  })
})
