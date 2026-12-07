import {
  BookOpen, Calendar, Camera, Church, Clapperboard, Coffee, Cross, Flame, GraduationCap,
  Guitar, Handshake, Heart, Headphones, Lightbulb, Megaphone, Mic, Moon, Music, Music2,
  PartyPopper, Play, Presentation, Rainbow, Sparkles, Star, Sun, Users, Video,
  type LucideIcon,
} from 'lucide-react'
import { useState } from 'react'

export const showIcons: { id: string; label: string; group: string; icon: LucideIcon }[] = [
  { id: 'cross', label: 'Cross', group: 'Church', icon: Cross },
  { id: 'church', label: 'Church', group: 'Church', icon: Church },
  { id: 'book', label: 'Reading', group: 'Church', icon: BookOpen },
  { id: 'heart', label: 'Care', group: 'Church', icon: Heart },
  { id: 'flame', label: 'Candle', group: 'Church', icon: Flame },
  { id: 'presentation', label: 'Presentation', group: 'Conference', icon: Presentation },
  { id: 'microphone', label: 'Speaker', group: 'Conference', icon: Mic },
  { id: 'people', label: 'People', group: 'Conference', icon: Users },
  { id: 'handshake', label: 'Welcome', group: 'Conference', icon: Handshake },
  { id: 'calendar', label: 'Event', group: 'Conference', icon: Calendar },
  { id: 'graduation', label: 'Learning', group: 'Conference', icon: GraduationCap },
  { id: 'coffee', label: 'Break', group: 'Conference', icon: Coffee },
  { id: 'party', label: 'Celebration', group: 'Party', icon: PartyPopper },
  { id: 'sparkles', label: 'Sparkles', group: 'Party', icon: Sparkles },
  { id: 'star', label: 'Star', group: 'Party', icon: Star },
  { id: 'rainbow', label: 'Rainbow', group: 'Party', icon: Rainbow },
  { id: 'music', label: 'Music', group: 'Live music', icon: Music },
  { id: 'music-notes', label: 'Band', group: 'Live music', icon: Music2 },
  { id: 'guitar', label: 'Guitar', group: 'Live music', icon: Guitar },
  { id: 'headphones', label: 'Sound', group: 'Live music', icon: Headphones },
  { id: 'megaphone', label: 'Announcement', group: 'Live music', icon: Megaphone },
  { id: 'play', label: 'Start', group: 'General', icon: Play },
  { id: 'sun', label: 'Day', group: 'General', icon: Sun },
  { id: 'moon', label: 'Evening', group: 'General', icon: Moon },
  { id: 'light', label: 'Light', group: 'General', icon: Lightbulb },
  { id: 'camera', label: 'Camera', group: 'General', icon: Camera },
  { id: 'video', label: 'Video', group: 'General', icon: Video },
  { id: 'film', label: 'Film', group: 'General', icon: Clapperboard },
]

export function ShowIcon({ id, className }: { id?: string; className?: string }) {
  const Icon = showIcons.find((item) => item.id === id)?.icon
  return Icon ? <Icon className={className} aria-hidden="true" focusable="false" strokeWidth={2} /> : null
}

export function ShowIconPicker({ value, buttonNumber, onChange }: { value: string; buttonNumber: number; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const selected = showIcons.find((icon) => icon.id === value)
  return <details className="show-icon-picker" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>Button {buttonNumber} image: {selected?.label ?? (value ? `Unknown (${value})` : 'None')}</summary>
    {open && <div className="show-icon-library">
      <button type="button" className="show-icon-choice" aria-pressed={!value} onClick={() => onChange('')}>No image</button>
      {[...new Set(showIcons.map((icon) => icon.group))].map((group) => <fieldset key={group}>
        <legend>{group}</legend>
        <div className="show-icon-choices">{showIcons.filter((icon) => icon.group === group).map((icon) =>
          <button type="button" key={icon.id} className="show-icon-choice" aria-pressed={value === icon.id} onClick={() => onChange(icon.id)}>
            <ShowIcon id={icon.id} /><span>{icon.label}</span>
          </button>)}</div>
      </fieldset>)}
    </div>}
  </details>
}

export function ShowIconCredits() {
  return <details className="show-icon-credits"><summary>Show image library credits</summary>
    <p>Lucide icons, ISC License. Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.</p>
    <p>Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.</p>
    <p>THE SOFTWARE IS PROVIDED &quot;AS IS&quot; AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.</p>
  </details>
}
