import { cx } from './ui/cx'

/** ICN-1: the fan-project notice, on the sign-in screen and in the account menu. Matches the README. */
export function FanNotice({ className }: { className?: string }) {
  return (
    <p className={cx('text-xs leading-relaxed text-muted', className)}>
      Fan-made and unofficial. Not affiliated with HoYoverse, Kuro Games, Hotta Studio or Perfect World. Game
      names, icons and art belong to their respective owners.
    </p>
  )
}
