// ★★★★☆ with the number for screen readers.
export function Stars({ value }: { value: number }) {
  return (
    <span className={value <= 2 ? "stars stars-low" : "stars"} aria-label={`${value} out of 5 stars`} title={`${value}/5`}>
      {"★".repeat(value)}
      <span className="stars-off">{"★".repeat(5 - value)}</span>
    </span>
  );
}
