// A live field group's card: a view of its own where it has one (the
// horizon for attitude), otherwise the plain list of values.
import type { Live } from '@/hooks/useLive.ts';
import { isStale, type FieldGroup } from '@/lib/live.ts';
import { FieldCard } from './Live.tsx';
import { AttitudeCard } from './Horizon.tsx';

export function LiveGroupCard({ group, live, marked = false }: { group: FieldGroup; live: Live; marked?: boolean }) {
  if (group.id === 'attitude') return <AttitudeCard group={group} live={live} marked={marked} />;
  return (
    <FieldCard group={group} values={live.data.telem} stale={isStale(live.data, 'telem', live.now)} marked={marked} />
  );
}

// Field groups with no settings beside them, two to a row.
export function LiveGroupGrid({ groups, live }: { groups: FieldGroup[]; live: Live }) {
  if (groups.length === 0) return null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {groups.map((g) => (
        <LiveGroupCard key={g.id} group={g} live={live} />
      ))}
    </div>
  );
}
