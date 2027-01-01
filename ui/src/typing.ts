/** Is the reader writing into a field right now? Then no key of the page does anything. */
export const typing = (e: KeyboardEvent) => { const el = e.target as HTMLElement | null; return !!el?.closest?.('input:not([type=range]), textarea, select, [contenteditable]') }
