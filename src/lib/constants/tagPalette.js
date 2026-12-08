/**
 * Fixed palette for tag colors.
 *
 * Deliberately uses saturated 600–900-level shades: light colors disappear at
 * the low alphas used for severity 1, and two pale tags become
 * indistinguishable. The fallback gray is intentionally not in this list so it
 * cannot collide with a real tag color.
 */
export const TAG_COLOR_PALETTE = [
  { name: 'Red', value: '#dc2626' },
  { name: 'Orange', value: '#ea580c' },
  { name: 'Amber', value: '#d97706' },
  { name: 'Yellow', value: '#ca8a04' },
  { name: 'Lime', value: '#65a30d' },
  { name: 'Green', value: '#16a34a' },
  { name: 'Emerald', value: '#059669' },
  { name: 'Teal', value: '#0d9488' },
  { name: 'Cyan', value: '#0891b2' },
  { name: 'Sky', value: '#0284c7' },
  { name: 'Blue', value: '#2563eb' },
  { name: 'Indigo', value: '#4f46e5' },
  { name: 'Violet', value: '#7c3aed' },
  { name: 'Purple', value: '#9333ea' },
  { name: 'Fuchsia', value: '#c026d3' },
  { name: 'Pink', value: '#db2777' },
  { name: 'Brown', value: '#92400e' },
  { name: 'Olive', value: '#4d7c0f' },
  { name: 'Navy', value: '#1e3a8a' },
  { name: 'Maroon', value: '#9f1239' },
  { name: 'Plum', value: '#6b21a8' },
  { name: 'Slate', value: '#475569' },
  { name: 'Stone', value: '#57534e' },
  { name: 'Charcoal', value: '#1f2937' },
]

export const TAG_COLOR_VALUES = TAG_COLOR_PALETTE.map((color) => color.value)
