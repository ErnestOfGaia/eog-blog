import Link from 'next/link'

export interface TagCount {
  tag: string
  n: number
}

/**
 * Tag cloud + filter control for the blog index.
 *
 * Rendered ONCE, after the post list in DOM order. That order is what mobile
 * wants ("at the end of the blog list, not an overlay"), and desktop lifts the
 * same element into a fixed right-hand rail with CSS. Rendering it twice behind
 * `hidden`/`xl:hidden` would duplicate a nav landmark for screen readers, which
 * is a real cost for no benefit when one element can be in the right place for
 * both.
 *
 * The rail only engages at `xl` (1280px). The index column is max-w-3xl (48rem)
 * and centred, so its right edge sits at 50% + 24rem; the rail starts at
 * 50% + 25rem and is 13rem wide, needing ~76rem of viewport. Below that it stays
 * in flow rather than overlapping the text.
 */
export function TagCloud({
  tags,
  activeTag,
}: {
  tags: TagCount[]
  activeTag: string | null
}) {
  if (tags.length === 0) return null

  const max = Math.max(...tags.map((t) => t.n))
  const min = Math.min(...tags.map((t) => t.n))

  // Size by frequency — that is what makes it a cloud rather than a list. When
  // every tag has the same count (min === max) the ratio is undefined, so fall
  // back to a flat mid-size instead of dividing by zero.
  function sizeFor(n: number): string {
    if (max === min) return '0.9375rem'
    const ratio = (n - min) / (max - min)
    return `${(0.8125 + ratio * 0.5).toFixed(4)}rem`
  }

  return (
    <nav
      aria-label="Filter posts by tag"
      className="
        mt-14 border-t border-stone-200 pt-6
        xl:fixed xl:top-24 xl:left-[calc(50%+25rem)] xl:mt-0 xl:w-52
        xl:border-t-0 xl:border-l xl:border-stone-200 xl:pl-5 xl:pt-0
      "
    >
      <h2 className="text-xs font-semibold uppercase tracking-widest text-stone-500">
        Browse by tag
      </h2>

      <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-2">
        {tags.map(({ tag, n }) => {
          const isActive = tag === activeTag
          return (
            <Link
              key={tag}
              // Clicking the active tag clears the filter, so the control that
              // switched it on is the one that switches it off.
              href={isActive ? '/' : `/?tag=${encodeURIComponent(tag)}`}
              style={{ fontSize: sizeFor(n) }}
              aria-current={isActive ? 'true' : undefined}
              className={`leading-tight transition-colors ${
                isActive
                  ? 'font-semibold text-eog-teal underline underline-offset-4'
                  : 'text-eog-navy hover:text-eog-teal'
              }`}
            >
              {tag}
              <span className="ml-1 align-super text-[0.625rem] text-stone-400">{n}</span>
            </Link>
          )
        })}
      </div>

      {activeTag && (
        <Link
          href="/"
          className="mt-4 inline-block text-xs font-medium text-stone-500 hover:text-eog-teal"
        >
          ← Show all posts
        </Link>
      )}
    </nav>
  )
}
