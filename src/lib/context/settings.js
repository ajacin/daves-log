import { create } from 'zustand'
import { DEFAULT_TAG_COLOR, normalizeHexColor } from '../utils/tagColors'
import { normalizeTag } from '../utils/taskSyntax'

const SIDEPANEL_KEY = 'sidePanelModeV1'

// Keys stored inside the Appwrite account preferences object.
const TAG_COLORS_PREF = 'tagColors'
const FALLBACK_TAG_COLOR_PREF = 'fallbackTagColor'

function readTagColors(prefs) {
  const value = prefs?.[TAG_COLORS_PREF]
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}

  return Object.entries(value).reduce((acc, [tag, color]) => {
    const key = normalizeTag(tag)
    if (key) acc[key] = normalizeHexColor(color)
    return acc
  }, {})
}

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
  isPrefsLoaded: false,

  loadPreferences: async () => {
    try {
      // Imported lazily so rendering the task UI never requires Appwrite at module load.
      const { account } = await import('../appwrite')
      const prefs = (await account.getPrefs()) || {}
      set({
        prefs,
        tagColors: readTagColors(prefs),
        fallbackTagColor: normalizeHexColor(prefs[FALLBACK_TAG_COLOR_PREF], DEFAULT_TAG_COLOR),
        isPrefsLoaded: true,
      })
    } catch (error) {
      console.error('Failed to load task color preferences:', error)
      set({ isPrefsLoaded: true })
    }
  },

  setTagColor: (tag, color) => {
    const key = normalizeTag(tag)
    if (!key) return
    set((state) => ({
      tagColors: {
        ...state.tagColors,
        [key]: normalizeHexColor(color),
      },
    }))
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

  setFallbackTagColor: (color) => {
    set({ fallbackTagColor: normalizeHexColor(color, DEFAULT_TAG_COLOR) })
  },

  /**
   * Persist the local tag-color state to Appwrite account preferences.
   * Existing unrelated preferences are preserved.
   */
  savePreferences: async () => {
    const { tagColors, fallbackTagColor } = get()

    try {
      const { account } = await import('../appwrite')
      const current = (await account.getPrefs()) || {}
      const nextPrefs = {
        ...current,
        [TAG_COLORS_PREF]: tagColors,
        [FALLBACK_TAG_COLOR_PREF]: fallbackTagColor,
      }

      await account.updatePrefs(nextPrefs)
      set({ prefs: nextPrefs })
      return true
    } catch (error) {
      console.error('Failed to save task color preferences:', error)
      return false
    }
  },
}))
