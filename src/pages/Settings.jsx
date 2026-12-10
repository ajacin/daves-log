import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { useSettings } from '../lib/context/settings'
import { useIdeas } from '../lib/context/ideas'
import { useMobileNav } from '../lib/hooks/useMobileNav'
import { PREDEFINED_TAGS } from '../lib/constants/tags'
import { TAG_COLOR_PALETTE } from '../lib/constants/tagPalette'
import { normalizeTag } from '../lib/utils/taskSyntax'
import {
  DEFAULT_TAG_COLOR,
  firstFreePaletteColor,
  getPaletteColorName,
  normalizePaletteColor,
} from '../lib/utils/tagColors'

export function Settings() {
  const {
    sidePanelMode,
    setSidePanelMode,
    boardLayout,
    setBoardLayout,
    tagColors,
    setTagColor,
    removeTagColor,
    loadPreferences,
    savePreferences,
  } = useSettings()
  const ideas = useIdeas()
  const isMobileNav = useMobileNav()

  const [search, setSearch] = useState('')
  const [newTag, setNewTag] = useState('')
  const [paletteTag, setPaletteTag] = useState(null)

  useEffect(() => {
    loadPreferences()
  }, [loadPreferences])

  const sidePanelOptions = [
    { value: 'auto', label: 'Automatic', description: "Automatically hide the menu when I'm working or switch screens" },
    { value: 'pinned', label: 'Pinned', description: 'Always keep the menu open' },
    { value: 'manual', label: 'Manual', description: 'Show the menu only when I tap the icon' },
  ]

  const boardLayoutOptions = [
    {
      value: 'row',
      label: 'Single row',
      description: 'Columns stay in one row and scroll sideways only when they do not fit.',
    },
    {
      value: 'grid',
      label: 'Wrapped grid',
      description: 'Columns wrap into rows and fit the screen without sideways scrolling.',
    },
  ]

  const knownTags = useMemo(() => {
    const tagSet = new Set(PREDEFINED_TAGS)

    ideas.current.forEach((task) => {
      (task.tags || []).forEach((tag) => tagSet.add(normalizeTag(tag)))
    })

    Object.keys(tagColors).forEach((tag) => tagSet.add(normalizeTag(tag)))
    tagSet.delete('')

    return Array.from(tagSet).sort((a, b) => {
      const aConfigured = Boolean(tagColors[a])
      const bConfigured = Boolean(tagColors[b])
      if (aConfigured !== bConfigured) return aConfigured ? -1 : 1
      return a.localeCompare(b)
    })
  }, [ideas, tagColors])

  const visibleTags = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return knownTags
    return knownTags.filter((tag) => tag.includes(query))
  }, [knownTags, search])

  const persist = async () => {
    const saved = await savePreferences()
    if (!saved) toast.error('Could not save tag colors')
    return saved
  }

  const handleAddTag = async (event) => {
    event.preventDefault()
    const tag = normalizeTag(newTag)
    if (!tag) return

    setNewTag('')

    // Existing tags just open their swatch picker.
    if (tagColors[tag]) {
      setPaletteTag(tag)
      return
    }

    const freeColor = firstFreePaletteColor(tagColors)
    if (!freeColor) {
      toast.error('All palette colors are in use')
      return
    }

    if (!setTagColor(tag, freeColor)) {
      toast.error('Could not assign a color')
      return
    }

    await persist()
    setPaletteTag(tag)
  }

  const handleAssignColor = async (tag, color) => {
    if (!setTagColor(tag, color)) {
      toast.error('That color is already used by another tag')
      return
    }
    await persist()
  }

  const handleRemoveTag = async (tag) => {
    removeTagColor(tag)
    await persist()
  }

  const paletteColor = paletteTag ? tagColors[paletteTag] : null

  return (
    <div className={`mx-auto min-h-screen max-w-xl bg-td-bg ${isMobileNav ? 'pb-24' : 'pb-8'}`}>
      <header className="border-b border-td-border px-4 py-5 pt-[max(1rem,env(safe-area-inset-top))] md:pt-5">
        <h1 className="text-2xl font-semibold tracking-tight text-td-text md:text-lg">Settings</h1>
        <p className="mt-0.5 text-base text-td-muted md:text-td-sm">
          Task colors and display preferences
        </p>
      </header>

      <div className="space-y-8 px-4 py-5">
        {/* Tag colors */}
        <section>
          <h2 className="text-td-base font-medium text-td-text md:text-td-sm">Tag colors</h2>
          <p className="mt-1 text-td-sm text-td-muted">
            Task rows take the color of their first tagged color. Severity sets the shade:
            1 is lightest, 4 is darkest. Each palette color belongs to one tag at a time.
          </p>

          <div className="mt-4 flex items-center gap-3 border border-td-border px-3 py-2.5">
            <span
              className="h-9 w-9 shrink-0 border border-td-border"
              style={{ backgroundColor: DEFAULT_TAG_COLOR }}
              aria-hidden
            />
            <div className="min-w-0 flex-1">
              <p className="text-td-sm font-medium text-td-text">Fallback color</p>
              <p className="text-td-xs text-td-faint">
                Neutral gray for tasks with no tagged color
              </p>
            </div>
            <span className="shrink-0 text-td-xs uppercase tabular-nums text-td-faint">
              Fixed
            </span>
          </div>

          <div className="mt-3">
            <label htmlFor="tag-color-search" className="sr-only">
              Search tags
            </label>
            <input
              id="tag-color-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search tags…"
              className="w-full min-h-[44px] border border-td-border bg-transparent px-3 py-2 text-td-sm text-td-text placeholder:text-td-faint focus:outline-none md:min-h-0"
            />
          </div>

          <div className="mt-3 max-h-[26rem] overflow-y-auto overscroll-contain border border-td-border">
            {visibleTags.length === 0 ? (
              <p className="px-3 py-6 text-center text-td-sm text-td-faint">No matching tags</p>
            ) : (
              <ul className="divide-y divide-td-border">
                {visibleTags.map((tag) => {
                  const color = normalizePaletteColor(tagColors[tag])
                  const colorName = color ? getPaletteColorName(color) : null

                  return (
                    <li key={tag} className="flex items-center gap-3 px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => setPaletteTag(tag)}
                        aria-label={color ? `Change color for ${tag}` : `Assign color for ${tag}`}
                        className={`flex h-9 w-9 shrink-0 items-center justify-center border text-td-sm ${
                          color
                            ? 'border-td-border'
                            : 'border-dashed border-td-border text-td-faint hover:bg-td-hover'
                        }`}
                        style={color ? { backgroundColor: color } : undefined}
                      >
                        {!color && <span aria-hidden>+</span>}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-td-sm text-td-text">{tag}</p>
                        <p className="text-td-xs text-td-faint">
                          {colorName || 'No color'}
                        </p>
                      </div>
                      {color ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(tag)}
                          className="min-h-[36px] shrink-0 px-2 text-td-xs text-td-muted hover:text-red-500"
                        >
                          Clear
                        </button>
                      ) : (
                        <span className="shrink-0 text-td-xs text-td-faint">Fallback</span>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <form onSubmit={handleAddTag} className="mt-3 flex items-center gap-2">
            <input
              type="text"
              value={newTag}
              onChange={(event) => setNewTag(event.target.value)}
              placeholder="Add a tag…"
              maxLength="30"
              className="min-h-[44px] min-w-0 flex-1 border border-td-border bg-transparent px-3 py-2 text-td-sm text-td-text placeholder:text-td-faint focus:outline-none md:min-h-0"
            />
            <button
              type="submit"
              disabled={!normalizeTag(newTag)}
              className="min-h-[44px] shrink-0 border border-td-text px-3 py-2 text-td-sm text-td-text hover:bg-td-hover disabled:cursor-not-allowed disabled:opacity-40 md:min-h-0"
            >
              Add
            </button>
          </form>
          <p className="mt-1.5 text-td-xs text-td-faint">
            Adding a tag assigns the next free palette color; tap its swatch to change it.
          </p>
        </section>

        {/* Task board */}
        <section>
          <h2 className="text-td-base font-medium text-td-text md:text-td-sm">Task board</h2>
          <p className="mt-1 text-td-sm text-td-muted">
            Choose how the day columns are arranged on larger screens.
          </p>
          <div className="mt-3 space-y-2">
            {boardLayoutOptions.map((option) => {
              const selected = boardLayout === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setBoardLayout(option.value)}
                  aria-pressed={selected}
                  className={`block w-full border px-3 py-3 text-left transition-colors ${
                    selected
                      ? 'border-td-text bg-td-hover'
                      : 'border-td-border hover:bg-td-hover'
                  }`}
                >
                  <p className="text-td-sm font-medium text-td-text">{option.label}</p>
                  <p className="text-td-xs text-td-muted">{option.description}</p>
                </button>
              )
            })}
          </div>
        </section>

        {/* Side panel */}
        <section>
          <h2 className="text-td-base font-medium text-td-text md:text-td-sm">Side panel display</h2>
          <div className="mt-3 space-y-2">
            {sidePanelOptions.map((option) => {
              const selected = sidePanelMode === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setSidePanelMode(option.value)}
                  aria-pressed={selected}
                  className={`block w-full border px-3 py-3 text-left transition-colors ${
                    selected
                      ? 'border-td-text bg-td-hover'
                      : 'border-td-border hover:bg-td-hover'
                  }`}
                >
                  <p className="text-td-sm font-medium text-td-text">{option.label}</p>
                  <p className="text-td-xs text-td-muted">{option.description}</p>
                </button>
              )
            })}
          </div>
        </section>
      </div>

      {/* Palette picker */}
      {paletteTag && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tag-color-title"
        >
          <div
            className="absolute inset-0 bg-black/30"
            aria-hidden
            onClick={() => setPaletteTag(null)}
          />

          <div className="relative w-full max-w-md border border-td-border bg-td-bg p-4 shadow-xl sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 id="tag-color-title" className="text-td-base font-medium text-td-text">
                  Color for {paletteTag}
                </h3>
                <p className="mt-0.5 text-td-xs text-td-muted">
                  Each color can be used by one tag. Dimmed colors are already taken.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaletteTag(null)}
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center text-td-faint hover:text-td-text"
                aria-label="Close color picker"
              >
                ×
              </button>
            </div>

            <div className="mt-4 grid grid-cols-5 gap-2 sm:grid-cols-6">
              {TAG_COLOR_PALETTE.map(({ name, value }) => {
                const ownerTag = Object.entries(tagColors).find(
                  ([otherTag, otherColor]) => otherTag !== paletteTag && otherColor === value
                )?.[0]
                const selected = paletteColor === value

                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      if (ownerTag) {
                        toast(`That color is used by ${ownerTag}`)
                        return
                      }
                      handleAssignColor(paletteTag, value)
                    }}
                    aria-disabled={Boolean(ownerTag)}
                    aria-label={ownerTag ? `${name} (used by ${ownerTag})` : name}
                    aria-pressed={selected}
                    title={ownerTag ? `Used by ${ownerTag}` : name}
                    className={`flex h-11 items-center justify-center border-2 text-sm font-semibold text-white transition-opacity ${
                      selected
                        ? 'border-td-text ring-2 ring-td-text ring-offset-1'
                        : 'border-transparent'
                    } ${ownerTag ? 'cursor-not-allowed opacity-20' : 'hover:opacity-85'}`}
                    style={{ backgroundColor: value }}
                  >
                    {selected ? '✓' : ''}
                  </button>
                )
              })}
            </div>

            <p className="mt-3 text-td-xs text-td-muted">
              {paletteColor
                ? `Selected: ${getPaletteColorName(paletteColor) || paletteColor}`
                : 'No color assigned — this tag uses the fallback gray.'}
            </p>

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-td-border pt-3">
              {paletteColor ? (
                <button
                  type="button"
                  onClick={() => handleRemoveTag(paletteTag)}
                  className="min-h-[44px] px-2 text-td-sm text-td-muted hover:text-red-500"
                >
                  Remove color
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setPaletteTag(null)}
                className="min-h-[44px] border border-td-text px-4 text-td-sm text-td-text hover:bg-td-hover"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
