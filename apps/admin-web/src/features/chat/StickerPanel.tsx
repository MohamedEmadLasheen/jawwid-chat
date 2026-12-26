import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Icon } from '@/shared/components/Icon'
import { ContextMenu, menuPoint, type ContextItem } from './StickerContextMenu'
import { stickerApi, stickerKeys, type StickerItem } from './stickerApi'
import { groupVersions } from './stickerMath'
import { stickerCopyFor } from './stickerCopy'
import { StickerClipPlayer } from './StickerClipPlayer'

/** Small tiles keep the panel light: only the first few clips play, the rest show their poster. */
const MAX_PLAYING_TILES = 6
import './sticker.css'

/** The home is read again after a minute; a section after fifty (the server's links stay the same for an hour). */
const HOME_STALE_MS = 60_000
const SECTION_STALE_MS = 50 * 60_000

/** The account's sticker home: the button shows only when the server says the feature is on for this account. */
export function useStickerHome() {
  return useQuery({ queryKey: stickerKeys.home, queryFn: stickerApi.home, staleTime: HOME_STALE_MS, retry: false })
}

type Where = 'favourites' | 'mostUsed' | 'mine' | 'library'

/**
 * The sticker panel: the account's own stickers first (Favourites, Most used, My stickers), then the library's
 * sections as tabs, each read only when opened. One click sends; a right click offers favourite / remove.
 */
export function StickerPanel({ onPick, onCreate, onClose }: { onPick: (item: StickerItem) => void; onCreate: () => void; onClose: () => void }) {
  const { locale } = useI18n()
  const copy = stickerCopyFor(locale)
  const queryClient = useQueryClient()
  const home = useStickerHome()
  const [tab, setTab] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; item: StickerItem; where: Where } | null>(null)
  const [error, setError] = useState(false)

  const data = home.data
  const ownCount = data ? data.favourites.length + data.mostUsed.length + data.mine.length : 0
  // A new account (nothing of its own yet) opens on the first library section.
  const fallbackTab = ownCount > 0 || !data?.sections.length ? 'mine' : data.sections[0]!.id
  const active = tab ?? fallbackTab
  const section = useQuery({
    queryKey: stickerKeys.section(active),
    queryFn: () => stickerApi.section(active),
    enabled: !!data && active !== 'mine',
    staleTime: SECTION_STALE_MS,
  })

  const refresh = () => void queryClient.invalidateQueries({ queryKey: stickerKeys.all })
  const favourite = useMutation({
    mutationFn: (v: { id: string; on: boolean }) => stickerApi.favourite(v.id, v.on),
    onSuccess: () => {
      setError(false)
      refresh()
    },
    onError: () => setError(true),
  })
  const remove = useMutation({
    mutationFn: (id: string) => stickerApi.removeMine(id),
    onSuccess: () => {
      setError(false)
      refresh()
    },
    onError: () => setError(true),
  })

  const open = (e: React.MouseEvent, item: StickerItem, where: Where) => {
    e.preventDefault()
    setMenu({ at: menuPoint(e), item, where })
  }

  const menuItems = (m: NonNullable<typeof menu>): ContextItem[] => [
    {
      key: 'fav',
      label: m.item.favourite ? copy.removeFavourite : copy.addFavourite,
      onSelect: () => favourite.mutate({ id: m.item.id, on: !m.item.favourite }),
    },
    ...(m.where === 'mine' && m.item.kind === 'user'
      ? [{ key: 'remove', label: copy.removeMine, danger: true, onSelect: () => remove.mutate(m.item.id) }]
      : []),
  ]

  const grid = (items: StickerItem[], where: Where) => {
    let videos = 0
    return (
    <ul className="stk-grid">
      {groupVersions(items).map((versions) => (
        <li key={versions.map((v) => v.id).join('+')} className={versions.length > 1 ? 'stk-pair' : 'stk-single'}>
          {versions.map((item) => (
            <button
              key={item.id}
              type="button"
              className="stk-item"
              title={item.text ?? undefined}
              aria-label={item.text || copy.sticker}
              onClick={() => onPick(item)}
              onContextMenu={(e) => open(e, item, where)}
            >
              {item.video?.url ? (
                <StickerClipPlayer video={item.video} poster={item.thumbUrl} alt="" showSound={false} autoplay={videos++ < MAX_PLAYING_TILES} testId="sticker-video-tile" />
              ) : (
                <img src={item.thumbUrl} alt="" loading="lazy" width={72} height={72} />
              )}
            </button>
          ))}
        </li>
      ))}
    </ul>
    )
  }

  const group = (title: string, items: StickerItem[], where: Where) =>
    items.length === 0 ? null : (
      <section className="stk-group" aria-label={title}>
        <h3 className="stk-group__title">{title}</h3>
        {grid(items, where)}
      </section>
    )

  return (
    <div className="stk-panel" role="dialog" aria-label={copy.panel} dir={locale === 'ar' ? 'rtl' : 'ltr'}>
      <div className="stk-panel__head">
        <div className="stk-tabs" role="tablist" aria-label={copy.panel}>
          {data && (
            <button type="button" role="tab" aria-selected={active === 'mine'} className="stk-tab" onClick={() => setTab('mine')}>
              {copy.mineTab}
            </button>
          )}
          {data?.sections.map((s) => (
            <button key={s.id} type="button" role="tab" aria-selected={active === s.id} className="stk-tab" onClick={() => setTab(s.id)}>
              {s.nameAr}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn--sm stk-create" onClick={onCreate}>
          <Icon name="plus" size={14} /> {copy.create}
        </button>
        <button type="button" className="btn btn--ghost btn--icon btn--sm" aria-label={copy.close} title={copy.close} onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="stk-body">
        {home.isLoading && <p className="stk-note">{copy.loading}</p>}
        {home.error && (
          <p className="stk-note" role="alert">
            {copy.failed}{' '}
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => void home.refetch()}>
              {copy.retry}
            </button>
          </p>
        )}
        {error && (
          <p className="stk-note" role="alert">
            {copy.actionFailed}
          </p>
        )}
        {data && active === 'mine' && (
          <>
            {ownCount === 0 && <p className="stk-note">{copy.emptyMine}</p>}
            {group(copy.favourites, data.favourites, 'favourites')}
            {group(copy.mostUsed, data.mostUsed, 'mostUsed')}
            {group(copy.myStickers, data.mine, 'mine')}
          </>
        )}
        {data && active !== 'mine' && (
          <>
            {section.isLoading && <p className="stk-note">{copy.loading}</p>}
            {section.error && (
              <p className="stk-note" role="alert">
                {copy.failed}{' '}
                <button type="button" className="btn btn--sm btn--ghost" onClick={() => void section.refetch()}>
                  {copy.retry}
                </button>
              </p>
            )}
            {section.data && (section.data.stickers.length === 0 ? <p className="stk-note">{copy.empty}</p> : grid(section.data.stickers, 'library'))}
          </>
        )}
      </div>
      {menu && <ContextMenu at={menu.at} items={menuItems(menu)} label={copy.panel} onClose={() => setMenu(null)} />}
    </div>
  )
}
