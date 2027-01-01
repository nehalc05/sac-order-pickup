import { Backpack, Calculator, Eraser, FileText, NotebookPen, Package, Paperclip, PenLine, Ruler, type LucideIcon } from 'lucide-react'

// The API has no product images, so pick an icon from the name and category
const rules: [RegExp, LucideIcon, string][] = [
  [/calculator/, Calculator, '#b8e1ff'],
  [/eraser|sharpener/, Eraser, '#ffd1df'],
  [/ruler|scale|geometry/, Ruler, '#c9f2d0'],
  [/\b(pen|pens|pencil|pencils|marker|markers|highlighter)\b/, PenLine, '#ffe08a'],
  [/notebook|register|diary/, NotebookPen, '#ffb3c7'],
  [/paper|ream|sheet|print/, FileText, '#ffd0ad'],
  [/file|folder|clip|stapler/, Paperclip, '#dcc8ff'],
  [/bag|pouch/, Backpack, '#c9f2d0'],
]

export default function ProductArt({ name, category }: { name: string; category: string }) {
  const find = (text: string) => rules.find(([pattern]) => pattern.test(text.toLowerCase()))
  const [, Icon, colour] = find(name) ?? find(category) ?? [null, Package, '#ffd0ad']

  return (
    <span aria-hidden="true" className="grid h-28 place-items-center rounded-md border-[3px] border-[#3a1620]" style={{ backgroundColor: colour }}>
      <span className="grid size-16 -rotate-6 place-items-center rounded-full border-[3px] border-[#3a1620] bg-white text-[#3a1620] shadow-[4px_4px_0_#3a1620]">
        <Icon size={32} strokeWidth={2.25} />
      </span>
    </span>
  )
}
