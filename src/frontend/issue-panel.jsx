import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, Heading, Inline, Lozenge, SectionMessage, Spinner, Stack, Strong, Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { severityAppearance, verdictAppearance, verdictHeadline } from './labels.js';

function Finding({ f }) {
  return (
    // The detail sits below the title row: next to the lozenge, a long detail squeezed the label to "che…".
    <Stack space="space.025">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={severityAppearance(f.severity)}>{f.severity}</Lozenge>
        <Text><Strong>{f.title}</Strong></Text>
      </Inline>
      <Text>{f.detail}</Text>
    </Stack>
  );
}

function App() {
  const [state, setState] = useState({ loading: true });
  const [saving, setSaving] = useState(false);

  const load = () => {
    setState({ loading: true });
    invoke('getIssuePreflight').then(setState).catch((e) => setState({ ok: false, error: String(e) }));
  };

  useEffect(load, []);

  const review = () => {
    setSaving(true);
    invoke('markReviewed')
      .then(setState)
      .catch((e) => setState({ ok: false, error: String(e) }))
      .finally(() => setSaving(false));
  };

  if (state.loading) return <Spinner label="Checking the context of this work item" />;
  if (!state.ok) {
    return (
      <SectionMessage appearance="error" title="Context Preflight could not run">
        <Text>{state.error}</Text>
      </SectionMessage>
    );
  }

  const r = state.result;
  const hasAckable = r.findings.some((f) => f.ackable);
  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={verdictAppearance(r.verdict)} isBold>{r.verdict}</Lozenge>
        <Heading as="h4">{verdictHeadline(r.verdict)}</Heading>
      </Inline>
      <Text>{r.text.split('\n')[1]}</Text>
      {r.findings.length === 0 ? (
        <Text>No open points found in the linked work, comments or change history.</Text>
      ) : (
        <Stack space="space.050">
          {r.findings.map((f) => <Finding key={f.fingerprint} f={f} />)}
        </Stack>
      )}
      {r.acknowledged.length > 0 && (
        <Text>{`${r.acknowledged.length} reviewed finding(s) hidden.`}</Text>
      )}
      <Inline space="space.100">
        {hasAckable && (
          <Button appearance="primary" onClick={review} isDisabled={saving}>
            {saving ? 'Saving…' : 'Mark reviewed'}
          </Button>
        )}
        <Button onClick={load}>Re-check</Button>
      </Inline>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
