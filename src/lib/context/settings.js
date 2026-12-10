import { create } from 'zustand'
import {
  DEFAULT_TAG_COLOR,
  migrateTagColors,
  normalizeHexColor,
  normalizePaletteColor,
} from '../utils/tagColors'
import { normalizeTag } from '../utils/taskSyntax'

const SIDEPANEL_KEY = 'sidePanelModeV1'

// Keys stored inside the Appwrite account preferences object.
const TAG_COLORS_PREF = 'tagColors'
const FALLBACK_TAG_COLOR_PREF = 'fallbackTagColor'
const BOARD_LAYOUT_PREF = 'taskBoardLayout'

const BOARD_LAYOUT_KEY = 'taskBoardLayoutV1'
const BOARD_LAYOUTS = new Set(['row', 'grid'])
const normalizeBoardLayout = (value) =>
  BOARD_LAYOUTS.has(value) ? value : 'row'

// Serialize preference writes so a migration save can never land after a newer
// user choice and overwrite it.
let saveQueue = Promise.resolve()

export const useSettings = create((set, get) => ({
  sidePanelMode: typeof window !== 'undefined' ? (localStorage.getItem(SIDEPANEL_KEY) || 'auto') : 'auto',
  setSidePanelMode: (mode) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem(SIDEPANEL_KEY, mode)
    }
    set({ sidePanelMode: mode })
  },

  // Account-level task appearance preferences (synced across devices).
  prefs: {},
  tagColors: {},
  fallbackTagColor: DEFAULT_TAG_COLOR,
  boardLayout: typeof window !== 'undefined'
    ? normalizeBoardLayout(localStorage.getItem(BOARD_LAYOUT_KEY))
    : 'row',
  isPrefsLoaded: false,

  setBoardLayout: (mode) => {
    const next = normalizeBoardLayout(mode)
    if (typeof window !== 'undefined') {
      localStorage.setItem(BOARD_LAYOUT_KEY, next)
    }
    set({ boardLayout: next })
    // Avoid writing empty tag-color state before account prefs have loaded.
    if (get().isPrefsLoaded) {
      void get().savePreferences()
    }
  },

  loadPreferences: async () => {
    try {
      // Let any in-flight color save finish before reading prefs back.
      await saveQueue

      // Imported lazily so rendering the task UI never requires Appwrite at module load.
      const { account } = await import('../appwrite')
      const prefs = (await account.getPrefs()) || {}
      const storedFallback = normalizeHexColor(
        prefs[FALLBACK_TAG_COLOR_PREF],
        DEFAULT_TAG_COLOR
      )
      const { tagColors, changed } = migrateTagColors(prefs[TAG_COLORS_PREF])
      const boardLayout = normalizeBoardLayout(
        prefs[BOARD_LAYOUT_PREF] || get().boardLayout
      )
      if (typeof window !== 'undefined') {
        localStorage.setItem(BOARD_LAYOUT_KEY, boardLayout)
      }

      set({
        prefs,
        tagColors,
        // The fallback is a fixed neutral gray, outside the tag palette.
        fallbackTagColor: DEFAULT_TAG_COLOR,
        boardLayout,
        isPrefsLoaded: true,
      })

      // Persist remapped/duplicate colors so the migration survives reloads.
      if (changed || storedFallback !== DEFAULT_TAG_COLOR) {
        await get().savePreferences()
      }
    } catch (error) {
      console.error('Failed to load task color preferences:', error)
      set({ isPrefsLoaded: true })
    }
  },

  setTagColor: (tag, color) => {
    const key = normalizeTag(tag)
    const paletteColor = normalizePaletteColor(color)
    if (!key || !paletteColor) return false

    const owner = Object.entries(get().tagColors).find(
      ([otherTag, value]) => otherTag !== key && value === paletteColor
    )
    if (owner) return false

    set((state) => ({
      tagColors: {
        ...state.tagColors,
        [key]: paletteColor,
      },
    }))
    return true
  },

  removeTagColor: (tag) => {
    const key = normalizeTag(tag)
    if (!key) return
    set((state) => {
      const next = { ...state.tagColors }
      delete next[key]
      return { tagColors: next }
    })
  },

  /**
   * Persist the local tag-color state to Appwrite account preferences.
   * Existing unrelated preferences are preserved.
   */
  savePreferences: async () => {
    const run = saveQueue.then(async () => {
      const { tagColors, fallbackTagColor, boardLayout } = get()

      try {
        const { account } = await import('../appwrite')
        const current = (await account.getPrefs()) || {}
        const nextPrefs = {
          ...current,
          [TAG_COLORS_PREF]: tagColors,
          [FALLBACK_TAG_COLOR_PREF]: fallbackTagColor,
          [BOARD_LAYOUT_PREF]: boardLayout,
        }

        await account.updatePrefs(nextPrefs)
        set({ prefs: nextPrefs })
        return true
      } catch (error) {
        console.error('Failed to save task color preferences:', error)
        return false
      }
    })

    saveQueue = run.then(() => undefined, () => undefined)
    return run
  },
}))
