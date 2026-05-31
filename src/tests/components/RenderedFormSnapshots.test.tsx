/**
 * Rendered-form snapshot tests (ustaxes-1.2).
 *
 * Renders each major input form/component against a populated redux store and
 * snapshots the resulting DOM. Any unreviewed change to a form's rendered
 * markup (fields, labels, structure) fails the committed snapshot, so CI
 * surfaces unintended UI drift during the Phase-3 migration.
 *
 * Components are rendered inside the same provider stack the app uses for these
 * forms: a redux Provider (so connected selectors resolve), a PagerContext
 * (so PagerButtons render), and a Router (so MUI links resolve).
 */
import { ReactElement } from 'react'
import { render } from '@testing-library/react'
import { Provider } from 'react-redux'
import { BrowserRouter as Router } from 'react-router-dom'
import {
  AccountType,
  FilingStatus,
  Income1099Type,
  Information,
  PersonRole
} from 'ustaxes/core/data'
import { InfoStore, createStoreUnpersisted } from 'ustaxes/redux/store'
import { blankState } from 'ustaxes/redux/reducer'
import { PagerButtons, PagerContext } from 'ustaxes/components/pager'

import TaxPayer from 'ustaxes/components/TaxPayer'
import W2JobInfo from 'ustaxes/components/income/W2JobInfo'
import F1099Info from 'ustaxes/components/income/F1099Info'
import RealEstate from 'ustaxes/components/income/RealEstate'
import OtherInvestments from 'ustaxes/components/income/OtherInvestments'
import PartnershipIncome from 'ustaxes/components/income/PartnershipIncome'
import StockOptions from 'ustaxes/components/income/StockOptions'
import ItemizedDeductions from 'ustaxes/components/deductions/ItemizedDeductions'
import F1098eInfo from 'ustaxes/components/deductions/F1098eInfo'
import EstimatedTaxes from 'ustaxes/components/payments/EstimatedTaxes'
import HealthSavingsAccounts from 'ustaxes/components/savingsAccounts/healthSavingsAccounts'
import IRA from 'ustaxes/components/savingsAccounts/IRA'
import Questions from 'ustaxes/components/Questions'
import RefundBankAccount from 'ustaxes/components/RefundBankAccount'

jest.setTimeout(60000)

// PagerButtons reaches into redux-persist; stub it so the connected form
// components render without a persisted store (matches existing form tests).
jest.mock('redux-persist', () => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  const real = jest.requireActual('redux-persist')
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return
  return {
    ...real,
    persistReducer: jest
      .fn()
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      .mockImplementation((_config, reducers) => reducers)
  }
})

// A representative populated return so the forms render with data, not empties.
const info: Information = {
  ...blankState,
  w2s: [
    {
      occupation: 'Engineer',
      income: 90000,
      medicareIncome: 90000,
      fedWithholding: 12000,
      ssWages: 90000,
      ssWithholding: 5580,
      medicareWithholding: 1305,
      employer: { EIN: '11-1111111', employerName: 'Acme Corp' },
      personRole: PersonRole.PRIMARY,
      state: 'CA',
      stateWages: 90000,
      stateWithholding: 4000
    }
  ],
  f1099s: [
    {
      payer: 'Big Bank',
      type: Income1099Type.INT,
      personRole: PersonRole.PRIMARY,
      form: { income: 350 }
    }
  ],
  realEstate: [
    {
      address: { address: '99 Rental Rd', city: 'Reno', state: 'NV' },
      rentalDays: 365,
      personalUseDays: 0,
      rentReceived: 24000,
      propertyType: 'singleFamily',
      qualifiedJointVenture: false,
      expenses: { mortgage: 6000, repairs: 3000, taxes: 2000 }
    }
  ],
  f1098es: [{ lender: 'Sallie', interest: 1200 }],
  taxPayer: {
    filingStatus: FilingStatus.S,
    primaryPerson: {
      firstName: 'Pat',
      lastName: 'Taxpayer',
      ssid: '111111111',
      role: PersonRole.PRIMARY,
      isBlind: false,
      dateOfBirth: new Date('1985-06-15'),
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
    FOREIGN_ACCOUNT_EXISTS: false
  },
  stateResidencies: [{ state: 'CA' }],
  refund: {
    routingNumber: '031005503',
    accountNumber: '528993284',
    accountType: AccountType.checking
  }
}

const renderForm = (component: ReactElement): HTMLElement => {
  const store: InfoStore = createStoreUnpersisted(info)
  const navButtons = <PagerButtons submitText="Save and Continue" />
  const { container } = render(
    <Provider store={store}>
      <Router>
        <PagerContext.Provider value={{ onAdvance: jest.fn(), navButtons }}>
          {component}
        </PagerContext.Provider>
      </Router>
    </Provider>
  )
  return container
}

// Each major input form/component gets a committed DOM snapshot.
const majorForms: [string, ReactElement][] = [
  ['TaxPayer', <TaxPayer key="tp" />],
  ['W2JobInfo', <W2JobInfo key="w2" />],
  ['F1099Info', <F1099Info key="1099" />],
  ['RealEstate', <RealEstate key="re" />],
  ['OtherInvestments', <OtherInvestments key="oi" />],
  ['PartnershipIncome', <PartnershipIncome key="pi" />],
  ['StockOptions', <StockOptions key="so" />],
  ['ItemizedDeductions', <ItemizedDeductions key="id" />],
  ['F1098eInfo', <F1098eInfo key="1098e" />],
  ['EstimatedTaxes', <EstimatedTaxes key="et" />],
  ['HealthSavingsAccounts', <HealthSavingsAccounts key="hsa" />],
  ['IRA', <IRA key="ira" />],
  ['Questions', <Questions key="q" />],
  ['RefundBankAccount', <RefundBankAccount key="rba" />]
]

describe('Rendered-form snapshots (major forms/components)', () => {
  it.each(majorForms)('%s renders a stable DOM', (_name, component) => {
    const container = renderForm(component)
    expect(container).toMatchSnapshot()
  })
})
