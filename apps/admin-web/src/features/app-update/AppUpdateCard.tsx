import { useId, useState } from 'react'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { useText } from '@/features/admin/copy'
import { isValidVersion, type UpdatePlatform, type UpdateSetting, type UpdateType } from './api'
import { useAppUpdateSettings, useSaveAppUpdate } from './hooks'
import { ERROR_BY_CODE, PLATFORM_LABEL, TYPE_LABEL, U } from './copy'

const PLATFORMS: readonly UpdatePlatform[] = ['ios', 'android']

/**
 * The app-update notice, the "App update" section of the Settings page (super admin only: the route is wrapped in SuperAdminOnly and the server
 * answers 403 COMM.APP_UPDATE_FORBIDDEN regardless). One row per store: the latest version live there, the type, Save.
 */
export function AppUpdateCard() {
  const tx = useText()
  const settings = useAppUpdateSettings()
  return (
    <section className="sheet fin-card" aria-label={tx(U.title)}>
      <h2 className="fin-card__title">{tx(U.title)}</h2>
      <p className="fin-help">{tx(U.help)}</p>
      <p className="fin-hint" role="note" data-testid="app-update-store-hint">{tx(U.storeHint)}</p>
      <QueryBoundary isLoading={settings.isLoading} error={settings.error} isEmpty={!settings.data} emptyTitle="" onRetry={() => void settings.refetch()}>
        {settings.data && (
          <ul className="fin-list">
            {PLATFORMS.map((p) => (
              <li key={p}><PlatformRow platform={p} saved={settings.data[p]} /></li>
            ))}
          </ul>
        )}
      </QueryBoundary>
    </section>
  )
}

function PlatformRow({ platform, saved }: { platform: UpdatePlatform; saved: UpdateSetting }) {
  const tx = useText()
  const { locale, t } = useI18n()
  const ids = { version: useId(), type: useId() }
  const [version, setVersion] = useState(saved.version)
  const [type, setType] = useState<UpdateType>(saved.type)
  const [confirming, setConfirming] = useState(false)
  const save = useSaveAppUpdate()
  const trimmed = version.trim()
  const badVersion = trimmed !== '' && !isValidVersion(trimmed)
  const name = tx(PLATFORM_LABEL[platform])

  const commit = () => save.mutate({ platform, setting: { version: trimmed, type } }, { onSuccess: () => setConfirming(false) })
  const errorText = (() => {
    const err = save.error
    if (err == null) return null
    if (!(err instanceof ApiError)) return t('common.offline')
    const known = ERROR_BY_CODE[err.code]
    return known ? tx(known) : err.localized(locale)
  })()

  return (
    <form
      className="fin-form fin-form--row"
      aria-label={name}
      onSubmit={(e) => {
        e.preventDefault()
        if (badVersion) return
        // Only "required" with a version set is a hard stop for people; that one is asked about.
        if (type === 'required' && trimmed !== '') setConfirming(true)
        else commit()
      }}
    >
      <h3 className="fin-line__name">{name}</h3>
      <div className="field">
        <label className="field__label" htmlFor={ids.version}>{tx(U.versionLabel)}</label>
        <input
          id={ids.version}
          className="input"
          type="text"
          inputMode="decimal"
          dir="ltr"
          placeholder={tx(U.versionHint)}
          value={version}
          onChange={(e) => setVersion(e.target.value)}
          aria-invalid={badVersion}
        />
        {badVersion && <p className="fin-error" role="alert">{tx(U.errVersion)}</p>}
      </div>
      <div className="field">
        <label className="field__label" htmlFor={ids.type}>{tx(U.typeLabel)}</label>
        <select id={ids.type} className="select" value={type} onChange={(e) => setType(e.target.value as UpdateType)}>
          {(['normal', 'required'] as const).map((k) => (
            <option key={k} value={k}>{tx(TYPE_LABEL[k])}</option>
          ))}
        </select>
      </div>
      <div className="fin-actions">
        <button type="submit" className="btn btn--primary" disabled={badVersion || save.isPending}>
          {save.isPending ? tx(U.saving) : tx(U.save)}
        </button>
      </div>
      {!confirming && errorText && <p className="fin-error" role="alert">{errorText}</p>}
      {save.isSuccess && !save.isPending && !errorText && <p className="fin-ok" role="status">{tx(U.saved)}</p>}
      {confirming && (
        <Dialog
          title={tx(U.confirmTitle)}
          onClose={() => setConfirming(false)}
          footer={
            <>
              <DialogCancelButton onClick={() => setConfirming(false)} />
              <button type="button" className="btn btn--primary" disabled={save.isPending} onClick={commit}>
                {save.isPending ? tx(U.saving) : tx(U.confirm)}
              </button>
            </>
          }
        >
          <p>{tx(U.confirmBody).replace('{platform}', name).replace('{version}', trimmed)}</p>
          {errorText && <p className="fin-error" role="alert">{errorText}</p>}
        </Dialog>
      )}
    </form>
  )
}
