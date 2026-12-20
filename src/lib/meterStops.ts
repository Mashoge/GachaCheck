// Where the diamonds on Genshin's meter thread go (GameMeter).
const QUARTERS = [25, 50, 75, 100]
const MAX_STEPS = 12 // past this, diamonds would crowd the thread: quarters instead

/** Where the diamonds go: one per step (e.g. per daily, same maths as the fill), or quarters. */
export function meterStops(steps?: number): number[] {
  if (!steps || steps < 2 || steps > MAX_STEPS) return QUARTERS
  return Array.from({ length: steps }, (_, i) => ((i + 1) / steps) * 100)
}
