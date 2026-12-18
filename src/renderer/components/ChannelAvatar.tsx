import type { ResolvedIcon } from '../lib'

/** Renders a single channel's circular avatar per its ResolvedIcon: the
 *  initials-default (deterministic text + background color, same look the
 *  pre-metadata nav always had), an emoji on a neutral background, a flat
 *  color swatch, or an uploaded image (cropped to fill the circle). */
export function ChannelAvatar({ icon }: { icon: ResolvedIcon }) {
  switch (icon.kind) {
    case 'initials':
      return <span className="ch-avatar" style={{ background: icon.color }} aria-hidden="true">{icon.text}</span>
    case 'emoji':
      return <span className="ch-avatar ch-avatar-emoji" aria-hidden="true">{icon.emoji}</span>
    case 'color':
      return <span className="ch-avatar" style={{ background: icon.color }} aria-hidden="true" />
    case 'image':
      return <span className="ch-avatar" aria-hidden="true"><img src={icon.dataUrl} alt="" /></span>
  }
}
