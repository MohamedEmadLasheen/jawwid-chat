import { useState, type ReactNode } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ApiError } from '@/core/api/errors'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import type { MoneyOutOptions, MoneyOutRow, Named } from './api'
import { FORM_CURRENCIES, M, PLATFORM, useCopy } from './copy'
import { MAX_RECEIPT_BYTES, RECEIPT_TYPES, currentMonth, monthBounds, parseAmount, today } from './format'
import { useCreateAds, useCreateExpense, useCreateRecurring, useReverse } from './hooks'

/** A department, line or platform name in the reader's language. */
export function useName() {
  const { locale } = useI18n()
  return (n: Named) => (locale === 'ar' ? n.nameAr : n.nameEn)
}

export function ErrorLine({ error }: { error: unknown }) {
  const tx = useCopy()
  const { locale } = useI18n()
  if (error == null) return null
  return (
    <div className="field__error" role="alert">
      {error instanceof ApiError ? error.localized(locale) : tx(M.generic)}
    </div>
  )
}

function SaveButton({ disabled, pending, onClick }: { disabled: boolean; pending: boolean; onClick: () => void }) {
  const tx = useCopy()
  return (
    <button type="button" className="btn btn--primary" disabled={disabled || pending} onClick={onClick}>
      {pending ? tx(M.saving) : tx(M.save)}
    </button>
  )
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      {children}
      {hint && <span className="field__hint">{hint}</span>}
    </label>
  )
}

export function DepartmentSelect({ options, value, onChange, label, any }: { options: MoneyOutOptions; value: string; onChange: (v: string) => void; label: string; any?: string }) {
  const name = useName()
  return (
    <Field label={label}>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        {any !== undefined ? <option value="">{any}</option> : null}
        {options.departments.map((d) => (
          <option key={d.key} value={d.key}>
            {name(d)}
          </option>
        ))}
      </select>
    </Field>
  )
}

/** Lines of the chosen department (all of them when no department is chosen). */
export function LineSelect({ options, department, value, onChange, label, any }: { options: MoneyOutOptions; department: string; value: string; onChange: (v: string) => void; label: string; any?: string }) {
  const name = useName()
  const lines = options.accounts.filter((a) => !department || a.departmentKey === department)
  return (
    <Field label={label}>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{any ?? ''}</option>
        {lines.map((a) => (
          <option key={a.key} value={a.key}>
            {name(a)}
          </option>
        ))}
      </select>
    </Field>
  )
}

function CurrencySelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: MoneyOutOptions }) {
  const tx = useCopy()
  const list = FORM_CURRENCIES.filter((c) => options.currencies.length === 0 || options.currencies.includes(c))
  return (
    <Field label={tx(M.currency)}>
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
        {list.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </Field>
  )
}

function AmountField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const tx = useCopy()
  return (
    <Field label={tx(M.amount)} hint={tx(M.amountHint)}>
      <input className="input" dir="ltr" inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}

export function AddExpenseDialog({ options, onClose }: { options: MoneyOutOptions; onClose: () => void }) {
  const tx = useCopy()
  const create = useCreateExpense()
  const [date, setDate] = useState(today())
  const [department, setDepartment] = useState(options.departments[0]?.key ?? '')
  const [account, setAccount] = useState('')
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('USD')
  const [note, setNote] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const fileBad = file !== null && (!RECEIPT_TYPES.includes(file.type) || file.size > MAX_RECEIPT_BYTES)
  const parsed = parseAmount(amount)
  const valid = Boolean(date && department && account && parsed && note.trim()) && !fileBad
  const submit = () => {
    if (!valid || !parsed) return
    create.mutate({ body: { date, department, account, currency, amount: parsed, note: note.trim() }, file }, { onSuccess: onClose })
  }
  return (
    <Dialog title={tx(M.add)} onClose={onClose} footer={<><DialogCancelButton onClick={onClose} /><SaveButton disabled={!valid} pending={create.isPending} onClick={submit} /></>}>
      <Field label={tx(M.date)}>
        <input className="input" type="date" dir="ltr" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <DepartmentSelect options={options} value={department} label={tx(M.department)} onChange={(v) => { setDepartment(v); setAccount('') }} />
      <LineSelect options={options} department={department} value={account} label={tx(M.moneyLine)} any={tx(M.choose)} onChange={setAccount} />
      <AmountField value={amount} onChange={setAmount} />
      <CurrencySelect value={currency} onChange={setCurrency} options={options} />
      <Field label={tx(M.noteShort)}>
        <input className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Field label={tx(M.receiptFile)} hint={fileBad ? tx(M.receiptBad) : undefined}>
        <input className="input" type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Field>
      <ErrorLine error={create.error} />
    </Dialog>
  )
}

export function AddAdsDialog({ options, onClose }: { options: MoneyOutOptions; onClose: () => void }) {
  const tx = useCopy()
  const create = useCreateAds()
  const [platform, setPlatform] = useState(options.adsPlatforms[0]?.key ?? 'meta')
  const [campaign, setCampaign] = useState('')
  const [department, setDepartment] = useState(options.departments.some((d) => d.key === 'sales') ? 'sales' : (options.departments[0]?.key ?? 'sales'))
  const [kind, setKind] = useState<'month' | 'range'>('month')
  const [month, setMonth] = useState(currentMonth())
  const [from, setFrom] = useState(today())
  const [to, setTo] = useState(today())
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('USD')
  const period = kind === 'month' ? monthBounds(month) : { from, to }
  const rangeBad = kind === 'range' && Boolean(from && to) && to < from
  const parsed = parseAmount(amount)
  const valid = Boolean(campaign.trim() && department && parsed && period.from && period.to) && !rangeBad
  const platforms = options.adsPlatforms.length > 0 ? options.adsPlatforms : Object.keys(PLATFORM).map((k) => ({ key: k, nameEn: PLATFORM[k]!.en, nameAr: PLATFORM[k]!.ar }))
  const name = useName()
  const submit = () => {
    if (!valid || !parsed) return
    create.mutate({ platform, campaign: campaign.trim(), department, from: period.from, to: period.to, amount: parsed, currency }, { onSuccess: onClose })
  }
  return (
    <Dialog title={tx(M.addAds)} onClose={onClose} footer={<><DialogCancelButton onClick={onClose} /><SaveButton disabled={!valid} pending={create.isPending} onClick={submit} /></>}>
      <Field label={tx(M.platform)}>
        <select className="select" value={platform} onChange={(e) => setPlatform(e.target.value)}>
          {platforms.map((p) => (
            <option key={p.key} value={p.key}>
              {PLATFORM[p.key] ? tx(PLATFORM[p.key]!) : name(p)}
            </option>
          ))}
        </select>
      </Field>
      <Field label={tx(M.campaignName)}>
        <input className="input" maxLength={120} value={campaign} onChange={(e) => setCampaign(e.target.value)} />
      </Field>
      <DepartmentSelect options={options} value={department} label={tx(M.department)} onChange={setDepartment} />
      <fieldset className="mo-radios">
        <legend className="field__label">{tx(M.periodKind)}</legend>
        <label className="mo-radio">
          <input type="radio" name="mo-period" checked={kind === 'month'} onChange={() => setKind('month')} />
          <span>{tx(M.periodMonth)}</span>
        </label>
        <label className="mo-radio">
          <input type="radio" name="mo-period" checked={kind === 'range'} onChange={() => setKind('range')} />
          <span>{tx(M.periodRange)}</span>
        </label>
      </fieldset>
      {kind === 'month' ? (
        <Field label={tx(M.month)}>
          <input className="input" type="month" dir="ltr" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </Field>
      ) : (
        <>
          <Field label={tx(M.from)}>
            <input className="input" type="date" dir="ltr" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label={tx(M.to)} hint={rangeBad ? tx(M.rangeInvalid) : undefined}>
            <input className="input" type="date" dir="ltr" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </>
      )}
      <AmountField value={amount} onChange={setAmount} />
      <CurrencySelect value={currency} onChange={setCurrency} options={options} />
      <ErrorLine error={create.error} />
    </Dialog>
  )
}

export function ReverseDialog({ row, label, onClose }: { row: MoneyOutRow; label: string; onClose: () => void }) {
  const tx = useCopy()
  const reverse = useReverse()
  const [reason, setReason] = useState('')
  const trimmed = reason.trim()
  return (
    <Dialog
      title={tx(M.reverseFor, { name: label })}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className="btn btn--primary" disabled={!trimmed || reverse.isPending} onClick={() => reverse.mutate({ id: row.id, reason: trimmed }, { onSuccess: onClose })}>
            {reverse.isPending ? tx(M.saving) : tx(M.reverse)}
          </button>
        </>
      }
    >
      <p className="mo-hint">{tx(M.reverseHint)}</p>
      <div className="field">
        <label className="field__label" htmlFor="mo-reason">
          {tx(M.reason)}
        </label>
        <textarea id="mo-reason" className="textarea" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        <span className="field__hint">{tx(M.reasonRequired)}</span>
      </div>
      <ErrorLine error={reverse.error} />
    </Dialog>
  )
}

export function AddRecurringDialog({ options, onClose }: { options: MoneyOutOptions; onClose: () => void }) {
  const tx = useCopy()
  const create = useCreateRecurring()
  const [name, setName] = useState('')
  const [department, setDepartment] = useState(options.departments[0]?.key ?? '')
  const [account, setAccount] = useState('')
  const [currency, setCurrency] = useState('USD')
  const [amount, setAmount] = useState('')
  const [day, setDay] = useState('1')
  const [note, setNote] = useState('')
  const parsed = parseAmount(amount)
  const dayN = /^\d{1,2}$/.test(day.trim()) ? Number(day) : 0
  const valid = Boolean(name.trim() && department && account && parsed && dayN >= 1 && dayN <= 31)
  const submit = () => {
    if (!valid || !parsed) return
    create.mutate({ name: name.trim(), department, account, currency, amount: parsed, dayOfMonth: dayN, ...(note.trim() ? { note: note.trim() } : {}) }, { onSuccess: onClose })
  }
  return (
    <Dialog title={tx(M.addRecurring)} onClose={onClose} footer={<><DialogCancelButton onClick={onClose} /><SaveButton disabled={!valid} pending={create.isPending} onClick={submit} /></>}>
      <Field label={tx(M.name)}>
        <input className="input" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <DepartmentSelect options={options} value={department} label={tx(M.department)} onChange={(v) => { setDepartment(v); setAccount('') }} />
      <LineSelect options={options} department={department} value={account} label={tx(M.moneyLine)} any={tx(M.choose)} onChange={setAccount} />
      <CurrencySelect value={currency} onChange={setCurrency} options={options} />
      <AmountField value={amount} onChange={setAmount} />
      <Field label={tx(M.dayOfMonth)}>
        <input className="input" dir="ltr" inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value)} />
      </Field>
      <Field label={tx(M.noteOptional)}>
        <input className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <ErrorLine error={create.error} />
    </Dialog>
  )
}
