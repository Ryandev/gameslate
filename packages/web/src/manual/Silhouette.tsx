/** A held-back thing's outline: a head and shoulders, one drawing for every kind (REFMAN-15). */
export function Silhouette() {
    return (
        <svg className="person-silhouette" viewBox="0 0 48 64" aria-hidden="true">
            <circle cx="24" cy="18" r="11" />
            <path d="M4 64c0-18 8-28 20-28s20 10 20 28z" />
        </svg>
    );
}
