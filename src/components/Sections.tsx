// The editor's cards: output slots as a table, everything else grouped by prefix.
import { useI18n } from '@/i18n/context.tsx';
import { anyDirty, buildSlots, hasRange, type Group, type Slot } from '@/lib/model.ts';
import type { Board } from '@/hooks/useBoard.ts';
import type { BoardInfo, Param } from '@/lib/types.ts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card.tsx';
import { Badge, Table, TableCell, TableHead, TableRow } from './ui/misc.tsx';
import { ParamControl, ParamMessage, controlId } from './ParamControl.tsx';
import { paramHelp, paramLabel, sourceLabel, unitLabel } from './labels.ts';

// Trim columns. Failsafe (fs/fs_value) has a page of its own.
const OUT_COLUMNS = ['min', 'center', 'max', 'reversed'] as const;
type OutColumn = (typeof OUT_COLUMNS)[number];

// The columns this firmware has.
function outColumns(slots: Slot[]): OutColumn[] {
  return OUT_COLUMNS.filter((c) => slots.some((s) => s.fields.some((p) => p.name === `out${s.index}.${c}`)));
}

function OutCell({ slot, column, board }: { slot: Slot; column: string; board: Board }) {
  return <ParamCell param={slot.fields.find((f) => f.name === `out${slot.index}.${column}`)} board={board} />;
}

// A table cell with a param's control and its message (empty without a param).
export function ParamCell({ param: p, board }: { param: Param | undefined; board: Board }) {
  return (
    <TableCell>
      {p && (
        <>
          <ParamControl param={p} board={board} labelled={false} />
          <ParamMessage param={p} board={board} />
        </>
      )}
    </TableCell>
  );
}

function OutHead({ column }: { column: OutColumn }) {
  const i18n = useI18n();
  return (
    <TableHead scope="col">
      {i18n.t(`param.out.${column}`)}
      {column !== 'reversed' && <span className="font-normal"> ({unitLabel(i18n, 'us')})</span>}
    </TableHead>
  );
}

// Min/center/max/reversed for some slots: the Pitch page's table.
export function SlotTrimTable({ slots, board }: { slots: Slot[]; board: Board }) {
  const i18n = useI18n();
  const cols = outColumns(slots);
  return (
    <Table>
      <thead>
        <TableRow>
          <TableHead scope="col">{i18n.t('outputs.col.slot')}</TableHead>
          {cols.map((c) => (
            <OutHead key={c} column={c} />
          ))}
        </TableRow>
      </thead>
      <tbody>
        {slots.map((slot) => (
          <TableRow key={slot.index}>
            <TableHead scope="row" className="text-foreground">
              {slot.label}
            </TableHead>
            {cols.map((c) => (
              <OutCell key={c} slot={slot} column={c} board={board} />
            ))}
          </TableRow>
        ))}
      </tbody>
    </Table>
  );
}

export function OutputsCard({ info, board }: { info: BoardInfo; board: Board }) {
  const i18n = useI18n();
  const slots = buildSlots(info, board.params, board.drafts);
  const cols = outColumns(slots);
  return (
    <Card aria-labelledby="group-outputs">
      <CardHeader>
        <CardTitle id="group-outputs">{i18n.t('group.outputs')}</CardTitle>
        <CardDescription>{i18n.t('outputs.help')}</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <thead>
            <TableRow>
              <TableHead scope="col">{i18n.t('outputs.col.slot')}</TableHead>
              <TableHead scope="col">{i18n.t('outputs.col.source')}</TableHead>
              {cols.map((c) => (
                <OutHead key={c} column={c} />
              ))}
            </TableRow>
          </thead>
          <tbody>
            {slots.map((slot) => (
              <TableRow key={slot.index}>
                <TableHead scope="row" className="text-foreground">
                  {slot.label}
                </TableHead>
                <TableCell className="whitespace-nowrap">
                  {slot.srcParam ? (
                    <>
                      <ParamControl param={slot.srcParam} board={board} labelled={false} />
                      <ParamMessage param={slot.srcParam} board={board} />
                    </>
                  ) : (
                    sourceLabel(i18n, slot)
                  )}
                </TableCell>
                {slot.kind !== 'function' &&
                !anyDirty(
                  cols.map((c) => slot.fields.find((f) => f.name === `out${slot.index}.${c}`)),
                  board.drafts,
                ) ? (
                  <TableCell colSpan={cols.length} className="text-muted-foreground italic">
                    {i18n.t(slot.kind === 'off' ? 'outputs.off_note' : 'outputs.passthrough_note')}
                  </TableCell>
                ) : (
                  cols.map((c) => <OutCell key={c} slot={slot} column={c} board={board} />)
                )}
              </TableRow>
            ))}
          </tbody>
        </Table>
      </CardContent>
    </Card>
  );
}

export function ParamField({ param: p, board }: { param: Param; board: Board }) {
  const i18n = useI18n();
  const help = paramHelp(i18n, p);
  return (
    <div className="border-t py-3 first:border-t-0 first:pt-0 last:pb-0">
      <label htmlFor={controlId(p)} className="mb-1.5 flex items-center gap-2 text-sm font-medium">
        {paramLabel(i18n, p)}
        {p.apply === 'reboot' && <Badge title={i18n.t('apply.reboot.title')}>{i18n.t('apply.reboot')}</Badge>}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <ParamControl param={p} board={board} />
        {p.unit && <span className="text-sm text-muted-foreground">{unitLabel(i18n, p.unit)}</span>}
        {hasRange(p) && (
          <span className="text-xs text-muted-foreground">
            {i18n.formatNumber(p.min ?? 0)}–{i18n.formatNumber(p.max ?? 0)}
          </span>
        )}
      </div>
      {help && <p className="mt-1 text-xs text-muted-foreground">{help}</p>}
      <ParamMessage param={p} board={board} />
    </div>
  );
}

export function GroupCard({ group, board }: { group: Group; board: Board }) {
  const i18n = useI18n();
  return (
    <Card aria-labelledby={`group-${group.id}`}>
      <CardHeader>
        <CardTitle id={`group-${group.id}`}>{i18n.t(`group.${group.id}`)}</CardTitle>
      </CardHeader>
      <CardContent>
        {group.params.map((p) => (
          <ParamField key={p.name} param={p} board={board} />
        ))}
      </CardContent>
    </Card>
  );
}
