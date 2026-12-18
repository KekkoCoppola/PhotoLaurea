import './SectionDivider.css'

// "──── Festa ────": starts a party's part of the home and of an album.
export default function SectionDivider({ label }: { label: string }) {
  return (
    <h2 className="section-divider">
      <span>{label}</span>
    </h2>
  )
}
