/** Small decisions about what happens next, kept apart from the page so that a test can ask them. */

/** The play button and the space key. Playing from the last step starts over. `back` plays from the end to the start. */
export const pressPlay = (s: { play: boolean; at: number; n: number; back?: boolean }) => ({ play: !s.play, at: s.play ? s.at : s.back ? (s.at <= 0 ? s.n : s.at) : s.at >= s.n ? 0 : s.at })

/** `open` was called while this page is there. The same run may have grown since it was loaded: proofs, a fix, the final words. */
export const onShow = (to: string | null, here: string | null): 'ask again' | 'go there' => to === here ? 'ask again' : 'go there'
