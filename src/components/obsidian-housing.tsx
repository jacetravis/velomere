/** Decorative housing for the Obsidian projection device. It does not receive touches. */
export function ObsidianHousing() {
  return (
    <div className="obsidian" aria-hidden="true">
      <span className="obsidian__wall obsidian__wall--left" />
      <span className="obsidian__wall obsidian__wall--right" />
      <div className="obsidian__body">
        <div className="obsidian__plane" />
        <div className="obsidian__aperture">
          <span className="obsidian__core" />
        </div>
        <div className="obsidian__spill" />
        <div className="obsidian__face" />
        <div className="obsidian__cap obsidian__cap--left" />
        <div className="obsidian__cap obsidian__cap--right" />
        <div className="obsidian__cavity" />
        <div className="obsidian__socket" />
      </div>
    </div>
  );
}
