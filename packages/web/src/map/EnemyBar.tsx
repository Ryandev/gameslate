/* An enemy's small health bar (MAP-301): in its name label, under its pin where the name is hidden,
 * and in its card (MAP-303). It carries no name and no number, so it is aria-hidden: what it holds
 * back with the name it holds back here too. */
export function EnemyBar({ fill, className = '' }: { fill: number; className?: string }) {
    return (
        <span
            className={`enemy-health${fill >= 1 ? ' is-full' : ''} ${className}`.trim()}
            aria-hidden="true"
            data-testid="enemy-health"
        >
            <span className="enemy-health-fill" style={{ width: `${fill * 100}%` }} />
        </span>
    );
}
