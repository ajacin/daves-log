import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { useSettings } from '../lib/context/settings'
import { useIdeas } from '../lib/context/ideas'
import { useMobileNav } from '../lib/hooks/useMobileNav'
import { PREDEFINED_TAGS } from '../lib/constants/tags'
import { normalizeTag } from '../lib/utils/taskSyntax'
import { DEFAULT_TAG_COLOR, normalizeHexColor } from '../lib/utils/tagColors'

export function Settings() {
  const {
    sidePanelMode,
    setSidePanelMode,
    tagColors,
    fallbackTagColor,
    setTagColor,
    removeTagColor,
    setFallbackTagColor,
    loadPreferences,
    savePreferences,
  } = useSettings()
  const ideas = useIdeas()
  const isMobileNav = useMobileNav()

  const [search, setSearch] = useState('')
  const [newTag, setNewTag] = useState('')
  const [newTagColor, setNewTagColor] = useState(DEFAULT_TAG_COLOR)

  useEffect(() => {
    loadPreferences()
  }, [loadPreferences])

  const sidePanelOptions = [
    { value: 'auto', label: 'Automatic', description: "Automatically hide the menu when I'm working or switch screens" },
    { value: 'pinned', label: 'Pinned', description: 'Always keep the menu open' },
    { value: 'manual', label: 'Manual', description: 'Show the menu only when I tap the icon' },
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

    setTagColor(tag, newTagColor)
    setNewTag('')
    await persist()
  }

  const handleRemoveTag = async (tag) => {
    removeTagColor(tag)
    await persist()
  }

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
            1 is lightest, 4 is darkest. Tasks with no tag use the fallback color.
          </p>

          <div className="mt-4 flex items-center gap-3 border border-td-border px-3 py-2.5">
            <input
              type="color"
              value={fallbackTagColor}
              onChange={(event) => setFallbackTagColor(event.target.value)}
              onBlur={persist}
              className="h-9 w-9 shrink-0 cursor-pointer border border-td-border bg-transparent p-0.5"
              aria-label="Fallback color for untagged tasks"
            />
            <div className="min-w-0 flex-1">
              <p className="text-td-sm font-medium text-td-text">Fallback color</p>
              <p className="text-td-xs text-td-faint">Used when a task has no tagged color</p>
            </div>
            <span className="text-td-xs uppercase tabular-nums text-td-faint">
              {normalizeHexColor(fallbackTagColor)}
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
                  const configured = Boolean(tagColors[tag])
                  const color = configured ? tagColors[tag] : fallbackTagColor

                  return (
                    <li key={tag} className="flex items-center gap-3 px-3 py-2.5">
                      <input
                        type="color"
                        value={color}
                        onChange={(event) => setTagColor(tag, event.target.value)}
                        onBlur={persist}
                        className="h-9 w-9 shrink-0 cursor-pointer border border-td-border bg-transparent p-0.5"
                        aria-label={`Color for ${tag}`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-td-sm text-td-text">{tag}</p>
                        <p className="text-td-xs uppercase tabular-nums text-td-faint">
                          {configured ? color : 'fallback'}
                        </p>
                      </div>
                      {configured ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(tag)}
                          className="min-h-[36px] shrink-0 px-2 text-td-xs text-td-muted hover:text-red-500"
                        >
                          Clear
                        </button>
                      ) : (
                        <span className="shrink-0 text-td-xs text-td-faint">Default</span>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <form onSubmit={handleAddTag} className="mt-3 flex items-center gap-2">
            <input
              type="color"
              value={newTagColor}
              onChange={(event) => setNewTagColor(event.target.value)}
              className="h-10 w-10 shrink-0 cursor-pointer border border-td-border bg-transparent p-0.5"
              aria-label="Color for new tag"
            />
            <input
              type="text"
              value={newTag}
              onChange={(event) => setNewTag(event.target.value)}
              placeholder="Add a tag color…"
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
    </div>
  )
}
