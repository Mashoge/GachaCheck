import { createContext } from 'react'

/** UX-5: the deadline (ms) that may pulse on this page, or null. Set by Today; a DeadlineTag pulses when its own matches. */
export const PulseContext = createContext<number | null>(null)
