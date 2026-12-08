import {
  Activity, AudioLines, AudioWaveform, Baby, Bell, Bird, BookHeart, BookOpen, Cake, Calendar, Camera,
  Church, Clapperboard, CloudLightning, CloudMoon, CloudRain, Coffee, Cross, Crown, Disc3, Drama,
  Droplets, Drum, Eye, Feather, Flame, Flashlight, Flower2, Gem, Gift, GraduationCap, Guitar, Hand,
  HandHeart, HandHelping, HandMetal, Handshake, Heart, HeartCrack, Headphones, Hourglass, Infinity,
  KeyboardMusic, Laugh, Lectern, Lightbulb, ListMusic, Megaphone, Mic, MicVocal, Moon, MoonStar,
  Mountain, Music, Music2, PartyPopper, Pause, Piano, Play, Presentation, Rabbit, Rainbow, Repeat,
  Rocket, Shuffle, Siren, Smile, Snowflake, Sparkles, Speaker, Star, Sun, Sunrise, Sunset, Tornado,
  TreePine, TrendingUp, Trophy, Turtle, Users, Video, Waves, Wheat, Wine, Zap,
  type LucideIcon,
} from 'lucide-react'
import { useState } from 'react'

export type ShowIconEntry = { id: string; label: string; group: string; icon: LucideIcon; keywords?: string }

// Existing ids are persisted in saved shows; never rename or remove them.
export const showIcons: ShowIconEntry[] = [
  { id: 'cross', label: 'Cross', group: 'Church', icon: Cross },
  { id: 'church', label: 'Church', group: 'Church', icon: Church },
  { id: 'book', label: 'Reading', group: 'Church', icon: BookOpen, keywords: 'bible scripture' },
  { id: 'heart', label: 'Care', group: 'Church', icon: Heart, keywords: 'love' },
  { id: 'flame', label: 'Candle', group: 'Church', icon: Flame, keywords: 'fire light' },
  { id: 'worship', label: 'Worship', group: 'Church', icon: Hand, keywords: 'praise raised hands' },
  { id: 'prayer', label: 'Prayer', group: 'Church', icon: HandHeart, keywords: 'pray intercession' },
  { id: 'ministry', label: 'Ministry', group: 'Church', icon: HandHelping, keywords: 'altar call response help' },
  { id: 'sermon', label: 'Sermon', group: 'Church', icon: Lectern, keywords: 'preach message pulpit' },
  { id: 'devotion', label: 'Devotion', group: 'Church', icon: BookHeart, keywords: 'testimony reflection' },
  { id: 'spirit', label: 'Spirit', group: 'Church', icon: Bird, keywords: 'dove holy spirit' },
  { id: 'king', label: 'King', group: 'Church', icon: Crown, keywords: 'majesty glory' },
  { id: 'bell', label: 'Bells', group: 'Church', icon: Bell, keywords: 'call start' },
  { id: 'communion', label: 'Communion', group: 'Church', icon: Wine, keywords: 'eucharist lords supper' },
  { id: 'baptism', label: 'Baptism', group: 'Church', icon: Droplets, keywords: 'water' },
  { id: 'offering', label: 'Offering', group: 'Church', icon: Gift, keywords: 'giving collection' },
  { id: 'dedication', label: 'Dedication', group: 'Seasons & ceremonies', icon: Baby, keywords: 'child baptism' },
  { id: 'wedding', label: 'Wedding', group: 'Seasons & ceremonies', icon: Gem, keywords: 'ring marriage' },
  { id: 'memorial', label: 'Memorial', group: 'Seasons & ceremonies', icon: Flower2, keywords: 'funeral remembrance' },
  { id: 'christmas', label: 'Christmas', group: 'Seasons & ceremonies', icon: TreePine, keywords: 'advent' },
  { id: 'easter', label: 'Easter', group: 'Seasons & ceremonies', icon: Sunrise, keywords: 'resurrection sunrise' },
  { id: 'harvest', label: 'Harvest', group: 'Seasons & ceremonies', icon: Wheat, keywords: 'thanksgiving' },
  { id: 'winter', label: 'Winter', group: 'Seasons & ceremonies', icon: Snowflake, keywords: 'cold cool' },
  { id: 'presentation', label: 'Presentation', group: 'Conference', icon: Presentation },
  { id: 'microphone', label: 'Speaker', group: 'Conference', icon: Mic, keywords: 'talk' },
  { id: 'people', label: 'People', group: 'Conference', icon: Users, keywords: 'audience crowd' },
  { id: 'handshake', label: 'Welcome', group: 'Conference', icon: Handshake },
  { id: 'calendar', label: 'Event', group: 'Conference', icon: Calendar },
  { id: 'graduation', label: 'Learning', group: 'Conference', icon: GraduationCap },
  { id: 'coffee', label: 'Break', group: 'Conference', icon: Coffee },
  { id: 'award', label: 'Award', group: 'Conference', icon: Trophy, keywords: 'prize winner anthem' },
  { id: 'party', label: 'Celebration', group: 'Party', icon: PartyPopper },
  { id: 'sparkles', label: 'Sparkles', group: 'Party', icon: Sparkles },
  { id: 'star', label: 'Star', group: 'Party', icon: Star },
  { id: 'rainbow', label: 'Rainbow', group: 'Party', icon: Rainbow },
  { id: 'birthday', label: 'Birthday', group: 'Party', icon: Cake },
  { id: 'dj', label: 'DJ', group: 'Party', icon: Disc3, keywords: 'disco dance' },
  { id: 'music', label: 'Music', group: 'Live music', icon: Music },
  { id: 'music-notes', label: 'Band', group: 'Live music', icon: Music2 },
  { id: 'guitar', label: 'Guitar', group: 'Live music', icon: Guitar, keywords: 'guitar solo' },
  { id: 'headphones', label: 'Sound', group: 'Live music', icon: Headphones },
  { id: 'megaphone', label: 'Announcement', group: 'Live music', icon: Megaphone },
  { id: 'solo-spot', label: 'Solo spot', group: 'Live music', icon: Flashlight, keywords: 'spotlight solo follow' },
  { id: 'vocal-solo', label: 'Vocal solo', group: 'Live music', icon: MicVocal, keywords: 'singer lead solo' },
  { id: 'drum-solo', label: 'Drum solo', group: 'Live music', icon: Drum, keywords: 'drums percussion solo' },
  { id: 'piano', label: 'Piano', group: 'Live music', icon: Piano, keywords: 'piano solo' },
  { id: 'keys', label: 'Keys', group: 'Live music', icon: KeyboardMusic, keywords: 'keyboard synth solo' },
  { id: 'rock', label: 'Rock', group: 'Live music', icon: HandMetal, keywords: 'metal heavy' },
  { id: 'setlist', label: 'Set list', group: 'Live music', icon: ListMusic, keywords: 'song' },
  { id: 'loud', label: 'Loud', group: 'Live music', icon: Speaker, keywords: 'volume pa' },
  { id: 'encore', label: 'Encore', group: 'Live music', icon: Repeat, keywords: 'again repeat' },
  { id: 'interval', label: 'Interval', group: 'Live music', icon: Pause, keywords: 'pause break between songs' },
  { id: 'high-energy', label: 'High energy', group: 'Energetic songs', icon: Zap, keywords: 'fast power exciting' },
  { id: 'fast', label: 'Fast song', group: 'Energetic songs', icon: Rabbit, keywords: 'quick uptempo' },
  { id: 'exciting', label: 'Exciting', group: 'Energetic songs', icon: Rocket, keywords: 'launch big' },
  { id: 'build-up', label: 'Build-up', group: 'Energetic songs', icon: TrendingUp, keywords: 'rise crescendo bridge' },
  { id: 'drop', label: 'Drop', group: 'Energetic songs', icon: Tornado, keywords: 'chorus peak' },
  { id: 'strobe', label: 'Strobe', group: 'Energetic songs', icon: Siren, keywords: 'flash' },
  { id: 'storm', label: 'Storm', group: 'Energetic songs', icon: CloudLightning, keywords: 'intense dramatic' },
  { id: 'fast-changes', label: 'Fast changes', group: 'Energetic songs', icon: Shuffle, keywords: 'chase random' },
  { id: 'beat', label: 'Beat', group: 'Energetic songs', icon: Activity, keywords: 'pulse rhythm tempo' },
  { id: 'groove', label: 'Groove', group: 'Energetic songs', icon: AudioLines, keywords: 'funk dance' },
  { id: 'anthem', label: 'Anthem', group: 'Energetic songs', icon: Mountain, keywords: 'epic big chorus' },
  { id: 'happy', label: 'Happy', group: 'Energetic songs', icon: Smile, keywords: 'joy upbeat' },
  { id: 'joyful', label: 'Joyful', group: 'Energetic songs', icon: Laugh, keywords: 'celebration fun' },
  { id: 'ballad', label: 'Ballad', group: 'Slow & emotional songs', icon: Feather, keywords: 'slow soft gentle' },
  { id: 'slow', label: 'Slow song', group: 'Slow & emotional songs', icon: Turtle, keywords: 'calm downtempo' },
  { id: 'fade', label: 'Fade', group: 'Slow & emotional songs', icon: Sunset, keywords: 'fading ending outro' },
  { id: 'flowing', label: 'Flowing', group: 'Slow & emotional songs', icon: Waves, keywords: 'smooth slow' },
  { id: 'sad', label: 'Sad', group: 'Slow & emotional songs', icon: CloudRain, keywords: 'melancholy rain' },
  { id: 'heartbreak', label: 'Heartbreak', group: 'Slow & emotional songs', icon: HeartCrack, keywords: 'sad loss' },
  { id: 'dreamy', label: 'Dreamy', group: 'Slow & emotional songs', icon: MoonStar, keywords: 'night ambient' },
  { id: 'calm', label: 'Calm', group: 'Slow & emotional songs', icon: CloudMoon, keywords: 'quiet peaceful' },
  { id: 'ambient', label: 'Ambient', group: 'Slow & emotional songs', icon: AudioWaveform, keywords: 'pad soundscape' },
  { id: 'reflective', label: 'Reflective', group: 'Slow & emotional songs', icon: Hourglass, keywords: 'thoughtful still' },
  { id: 'eternal', label: 'Eternal', group: 'Slow & emotional songs', icon: Infinity, keywords: 'hymn timeless' },
  { id: 'drama', label: 'Drama', group: 'Slow & emotional songs', icon: Drama, keywords: 'theatre play' },
  { id: 'focus', label: 'Focus', group: 'Slow & emotional songs', icon: Eye, keywords: 'attention intimate' },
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

export function filterShowIcons(query: string): ShowIconEntry[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return showIcons
  return showIcons.filter((icon) => {
    const text = `${icon.label} ${icon.group} ${icon.id} ${icon.keywords ?? ''}`.toLowerCase()
    return terms.every((term) => text.includes(term))
  })
}

export function ShowIconPicker({ value, buttonNumber, onChange }: { value: string; buttonNumber: number; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const selected = showIcons.find((icon) => icon.id === value)
  const matches = filterShowIcons(query)
  return <details className="show-icon-picker" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>Button {buttonNumber} image: {selected?.label ?? (value ? `Unknown (${value})` : 'None')}</summary>
    {open && <div className="show-icon-library">
      <div className="show-icon-toolbar">
        <button type="button" className="show-icon-choice" aria-pressed={!value} onClick={() => onChange('')}>No image</button>
        <input type="search" value={query} placeholder="Search images, e.g. solo, ballad, fast" aria-label={`Search images for button ${buttonNumber}`} onChange={(event) => setQuery(event.target.value)} />
      </div>
      {matches.length === 0 && <p className="hint">No images match “{query}”.</p>}
      {[...new Set(matches.map((icon) => icon.group))].map((group) => <fieldset key={group}>
        <legend>{group}</legend>
        <div className="show-icon-choices">{matches.filter((icon) => icon.group === group).map((icon) =>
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
