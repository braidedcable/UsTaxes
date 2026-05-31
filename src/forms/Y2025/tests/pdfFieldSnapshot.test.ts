/**
 * Exported-PDF field/value snapshot tests (ustaxes-1.3).
 *
 * These lock down the PDF *field-mapping*: for each form in a fully-specified
 * return we capture, per IRS PDF field, the tuple (field name, kind, value)
 * that the engine writes, AND we round-trip through pdf-lib to capture the
 * values actually present in the exported PDF's AcroForm. Any change to which
 * field name receives which value — i.e. any field-mapping regression — fails
 * the committed snapshot.
 *
 * Raw PDF bytes are intentionally NOT snapshotted: pdf-lib output embeds
 * non-deterministic object ordering / metadata, so a byte snapshot would be
 * flaky. The exported field name -> value map is the deterministic,
 * meaningful representation of "the bytes that matter" for field-mapping, and
 * is what a human reviews when a diff appears.
 */
import { PDFDocument, PDFCheckBox, PDFRadioGroup } from 'pdf-lib'
import {
  AccountType,
  FilingStatus,
  Income1099Type,
  PersonRole,
  Supported1099,
  PlanType1099,
  Asset
} from 'ustaxes/core/data'
import { run } from 'ustaxes/core/util'
import { deriveFillInstructionsFromPdf } from 'ustaxes/core/pdfFiller/fillPdf'
import { FillInstruction } from 'ustaxes/core/pdfFiller'
import { displayRound } from 'ustaxes/core/irsForms/util'
import Form from 'ustaxes/core/irsForms/Form'
import { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import { blankState } from 'ustaxes/redux/reducer'
import { testKit, commonTests } from '.'

jest.setTimeout(120000)

beforeAll(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {
    // suppress the pdf-lib XFA warning noise
  })
})

// Normalize a field value into a stable, snapshot-friendly representation that
// matches what is actually rendered into the PDF (mirrors fillPdf.formatValue /
// displayRound): drop empty/undefined, keep booleans/radio selects, format
// numbers with displayRound, normalize numeric strings, leave SSNs/zips alone.
const normalizeValue = (
  v: FillInstruction['value']
): string | boolean | { select: number } | undefined => {
  if (v === undefined || v === '') return undefined
  if (typeof v === 'boolean') return v
  if (typeof v === 'object') return v // RadioSelect
  if (typeof v === 'number') return displayRound(v)?.toString() ?? undefined
  // numeric string that isn't an identifier (no leading zero)
  if (!v.startsWith('0')) {
    const n = Number(v)
    if (isFinite(n) && !isNaN(n))
      return displayRound(n)?.toString() ?? undefined
  }
  return v
}

interface FieldEntry {
  name: string
  kind: 'text' | 'checkbox' | 'radio'
  value: string | boolean | { select: number } | undefined
}

interface FormFieldMapping {
  tag: string
  sequenceIndex: number
  /** Only non-empty fields, in form order — the meaningful field-mapping. */
  fields: FieldEntry[]
}

/**
 * Capture the field-mapping the engine produces for a form: the explicit
 * fillInstructions() when present (Y2025 native path), else the positional
 * bridge. Values are normalized and empties dropped so the snapshot is the
 * set of fields that actually get written.
 */
const captureFieldMapping = async (form: Form): Promise<FormFieldMapping> => {
  const pdf = await testKit.downloader(`irs/${form.tag}.pdf`)
  const instructions =
    form.fillInstructions?.() ??
    deriveFillInstructionsFromPdf(pdf, form.renderedFields())

  const fields: FieldEntry[] = instructions
    .map((instr) => ({
      name: instr.name,
      kind: instr.kind,
      value: normalizeValue(instr.value)
    }))
    .filter((e) => e.value !== undefined)

  return {
    tag: form.tag,
    sequenceIndex: form.sequenceIndex,
    fields
  }
}

/**
 * Round-trip: build the real exported PDFs for the return, then read the
 * AcroForm of each back out and capture every set field's name -> value. This
 * is the "field per exported PDF" snapshot — it reflects what is actually in
 * the produced file, not just the engine's intended instructions.
 */
const captureExportedPdfFields = async (
  info: ValidatedInformation,
  assets: Asset<Date>[]
): Promise<Record<string, Record<string, string | boolean | number>>> => {
  const pdfsEither = await testKit.builder.build(info, assets).f1040Pdfs()
  const pdfs = run(pdfsEither).orThrow()
  const forms = run(testKit.builder.build(info, assets).f1040()).orThrow()

  const result: Record<string, Record<string, string | boolean | number>> = {}
  pdfs.forEach((pdf: PDFDocument, i: number) => {
    const tag = forms[i].tag
    const set: Record<string, string | boolean | number> = {}
    for (const field of pdf.getForm().getFields()) {
      const name = field.getName()
      if (field instanceof PDFCheckBox) {
        if (field.isChecked()) set[name] = true
      } else if (field instanceof PDFRadioGroup) {
        const selected = field.getSelected()
        if (selected !== undefined) set[name] = selected
      } else {
        // text field
        const tf = pdf.getForm().getTextField(name)
        const text = tf.getText()
        if (text !== undefined && text !== '') set[name] = text
      }
    }
    result[tag] = set
  })
  return result
}

const build1040Forms = (
  info: ValidatedInformation,
  assets: Asset<Date>[] = []
): Form[] => run(testKit.builder.build(info, assets).f1040()).orThrow()

// ── Fully-specified return: single filer with W-2s, 1099-INT/DIV/B, 1099-R ───
// Deterministic inputs => deterministic field mapping.
const f1099s: Supported1099[] = [
  {
    payer: 'Big Bank',
    type: Income1099Type.INT,
    personRole: PersonRole.PRIMARY,
    form: { income: 350 }
  },
  {
    payer: 'Index Fund',
    type: Income1099Type.DIV,
    personRole: PersonRole.PRIMARY,
    form: {
      dividends: 1200,
      qualifiedDividends: 900,
      totalCapitalGainsDistributions: 0
    }
  },
  {
    payer: 'Brokerage',
    type: Income1099Type.B,
    personRole: PersonRole.PRIMARY,
    form: {
      shortTermProceeds: 50000,
      shortTermCostBasis: 42000,
      longTermProceeds: 0,
      longTermCostBasis: 0
    }
  },
  {
    payer: 'Pension Co',
    type: Income1099Type.R,
    personRole: PersonRole.PRIMARY,
    form: {
      grossDistribution: 12000,
      taxableAmount: 12000,
      federalIncomeTaxWithheld: 1000,
      planType: PlanType1099.Pension
    }
  }
]

const richReturn: ValidatedInformation = {
  ...blankState,
  f1099s,
  w2s: [
    {
      occupation: 'Engineer',
      income: 90000,
      medicareIncome: 90000,
      fedWithholding: 12000,
      ssWages: 90000,
      ssWithholding: 5580,
      medicareWithholding: 1305,
      employer: { EIN: '24-0795445', employerName: 'Acme Corp' },
      personRole: PersonRole.PRIMARY,
      state: 'CA',
      stateWages: 90000,
      stateWithholding: 4000
    }
  ],
  taxPayer: {
    filingStatus: FilingStatus.S,
    primaryPerson: {
      firstName: 'Pat',
      lastName: 'Taxpayer',
      ssid: '693702494',
      role: PersonRole.PRIMARY,
      isBlind: false,
      dateOfBirth: new Date(1985, 5, 15),
      address: {
        address: '123 Main St',
        city: 'Livermore',
        state: 'CA',
        zip: '94550'
      },
      isTaxpayerDependent: false
    },
    dependents: []
  },
  questions: {
    CRYPTO: false,
    FOREIGN_ACCOUNT_EXISTS: false,
    FINCEN_114: false,
    FOREIGN_TRUST_RELATIONSHIP: false
  },
  stateResidencies: [{ state: 'CA' }],
  refund: {
    routingNumber: '031005503',
    accountNumber: '528993284',
    accountType: AccountType.checking
  }
} as ValidatedInformation

// ── OBBBA return: tips + overtime drive Schedule 1-A ─────────────────────────
const obbbReturn: ValidatedInformation = {
  ...blankState,
  w2s: [
    {
      occupation: 'Server',
      income: 60000,
      medicareIncome: 60000,
      fedWithholding: 5000,
      ssWages: 60000,
      ssWithholding: 3720,
      medicareWithholding: 870,
      employer: { EIN: '11-1111111', employerName: 'Diner Inc' },
      personRole: PersonRole.PRIMARY
    }
  ],
  taxPayer: {
    filingStatus: FilingStatus.S,
    primaryPerson: {
      firstName: 'Tip',
      lastName: 'Earner',
      ssid: '123456789',
      role: PersonRole.PRIMARY,
      isBlind: false,
      dateOfBirth: new Date(1990, 0, 1),
      address: { address: '1 Diner Way', city: 'Reno', state: 'NV' },
      isTaxpayerDependent: false
    },
    dependents: []
  },
  questions: {},
  obbbDeductions: {
    qualifiedTips: 18000,
    qualifiedOvertimePremium: 9000
  }
} as ValidatedInformation

describe('Exported-PDF field mapping snapshots (Y2025)', () => {
  it('rich return (W-2, 1099-INT/DIV/B, 1099-R): per-form field mapping', async () => {
    const forms = build1040Forms(richReturn)
    const mappings = await Promise.all(forms.map(captureFieldMapping))
    expect(mappings).toMatchSnapshot()
  })

  it('rich return: exported PDF AcroForm field values', async () => {
    const exported = await captureExportedPdfFields(richReturn, [])
    expect(exported).toMatchSnapshot()
  })

  it('OBBBA return (tips + overtime): per-form field mapping', async () => {
    const forms = build1040Forms(obbbReturn)
    const mappings = await Promise.all(forms.map(captureFieldMapping))
    expect(mappings).toMatchSnapshot()
  })

  it('OBBBA return: exported PDF AcroForm field values', async () => {
    const exported = await captureExportedPdfFields(obbbReturn, [])
    expect(exported).toMatchSnapshot()
  })

  it('rich return: F1040 native fillInstructions field names are stable', () => {
    const f1040 = commonTests.findF1040OrFail(build1040Forms(richReturn))
    const names = f1040.fillInstructions().map((i) => i.name)
    expect(names).toMatchSnapshot()
  })
})
