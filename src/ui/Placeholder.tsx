export function Placeholder({ title, owner, items }: { title: string; owner: string; items: string[] }) {
  return (
    <section>
      <h2>{title}</h2>
      <div className="placeholder">
        <p><b>V izdelavi</b> ({owner}). Tukaj bo:</p>
        <ul>{items.map((i) => <li key={i}>{i}</li>)}</ul>
      </div>
    </section>
  );
}
