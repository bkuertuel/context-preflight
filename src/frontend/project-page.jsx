import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, DynamicTable, Inline, Link, Lozenge, SectionMessage, Spinner, Stack, Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { verdictAppearance } from './labels.js';

const head = {
  cells: [
    { key: 'verdict', content: 'Preflight' },
    { key: 'item', content: 'Work item' },
    { key: 'status', content: 'Status' },
    { key: 'finding', content: 'Most important finding' },
  ],
};

function App() {
  const [state, setState] = useState({ loading: true });
  const load = () => {
    setState({ loading: true });
    invoke('getProjectPreflight').then(setState).catch((e) => setState({ ok: false, error: String(e) }));
  };
  useEffect(load, []);

  if (state.loading) return <Spinner label="Checking open work items" />;
  if (!state.ok) {
    return (
      <SectionMessage appearance="error" title="Context Preflight could not run">
        <Text>{state.error}</Text>
      </SectionMessage>
    );
  }
  const s = state.result;
  const rows = s.items.map((i) => ({
    key: i.issueKey,
    cells: [
      { key: 'verdict', content: <Lozenge appearance={verdictAppearance(i.verdict)} isBold>{i.verdict}</Lozenge> },
      { key: 'item', content: <Link href={`/browse/${i.issueKey}`}>{`${i.issueKey} ${i.summary}`}</Link> },
      { key: 'status', content: i.status },
      { key: 'finding', content: i.topFinding || '–' },
    ],
  }));
  return (
    <Stack space="space.200">
      <Text>{s.text.split('\n')[0]}</Text>
      <Text>Work in progress is checked first; each scan covers up to 15 open work items.</Text>
      <Inline space="space.100">
        <Lozenge appearance="removed">{`${s.totals.STOP} STOP`}</Lozenge>
        <Lozenge appearance="moved">{`${s.totals.CHECK} CHECK`}</Lozenge>
        <Lozenge appearance="success">{`${s.totals.GO} GO`}</Lozenge>
        <Button onClick={load}>Re-check</Button>
      </Inline>
      <DynamicTable head={head} rows={rows} emptyView="No open work items in this project." />
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
