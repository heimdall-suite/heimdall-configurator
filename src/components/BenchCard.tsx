// Connect to a board on the bench server, over the network (see README).
import { useState } from 'react';
import { useI18n } from '@/i18n/context.tsx';
import { BENCH_BOARDS, isBenchToken, loadBench, parseBenchAddress, saveBench } from '@/lib/bench.ts';
import type { Board } from '@/hooks/useBoard.ts';
import { Button } from './ui/button.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card.tsx';
import { Input, NativeSelect } from './ui/form.tsx';

export function BenchCard({ board }: { board: Board }) {
  const i18n = useI18n();
  const [{ address, token }, setBench] = useState(loadBench);
  const [error, setError] = useState<string | null>(null);
  const busy = board.status !== 'idle';

  function connect() {
    const r = parseBenchAddress(address, location.protocol === 'https:');
    if ('error' in r) {
      setError(r.error);
      return;
    }
    setError(null);
    saveBench(address.trim(), token);
    void board.connectBench(r.url, token);
  }

  return (
    <Card className="mx-auto w-full max-w-xl">
      <CardHeader>
        <CardTitle>{i18n.t('bench.title')}</CardTitle>
        <CardDescription>{i18n.t('bench.hint')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            connect();
          }}
        >
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
            {i18n.t('bench.address')}
            <Input
              className="w-full"
              value={address}
              placeholder="wss://bench.example.com"
              inputMode="url"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={error !== null}
              aria-describedby={error ? 'bench-error' : undefined}
              onChange={(e) => {
                setBench({ address: e.target.value, token });
                setError(null);
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {i18n.t('bench.board')}
            <NativeSelect
              value={token}
              onChange={(e) => isBenchToken(e.target.value) && setBench({ address, token: e.target.value })}
            >
              {BENCH_BOARDS.map((b) => (
                <option key={b.token} value={b.token}>
                  {b.board}
                </option>
              ))}
            </NativeSelect>
          </label>
          <Button type="submit" variant="outline" disabled={busy || address.trim() === ''}>
            {i18n.t('conn.connect')}
          </Button>
        </form>
        {error && (
          <p id="bench-error" role="alert" className="mt-2 text-sm text-destructive">
            {i18n.t(error)}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
