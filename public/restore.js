import { files, request } from './api-client.js';

/** Restores one cleanup turn by turn and reports what came back and what did not. */
export async function restoreAll(batchId, progress) {
  const outcome = { restored: 0, skipped: [], untried: 0, historySaved: true, failure: '' };
  try {
    let more = false;
    do {
      const turn = await request('/api/trash/restoreBatch', { batchId, skip: outcome.skipped.length });
      outcome.restored += turn.restored;
      outcome.skipped.push(...turn.skipped);
      outcome.historySaved = turn.historySaved;
      outcome.untried = turn.stalled + turn.remaining;
      if (turn.stalled) outcome.failure = 'o Windows demorou a responder. Use "Restaurar tudo" de novo.';
      // Without a saved history the same items would be offered again.
      more = turn.remaining > 0 && turn.historySaved && !turn.stalled;
      if (more) progress('Restaurando… ' + files(outcome.restored) + ' de volta, faltam ' + files(turn.remaining) + '.');
    } while (more);
  } catch (error) {
    outcome.failure = error.message || 'Restauração interrompida.';
  }
  return outcome;
}

export function restoreSummary({ restored, skipped, untried, historySaved, failure }) {
  let summary = 'Restaurados no local original: ' + files(restored) + '.';
  if (skipped.length) {
    summary += ' Não voltaram: ' + files(skipped.length) + '. Primeiro motivo: ' + skipped[0].name + ' — ' + skipped[0].reason;
  }
  if (!historySaved) summary += ' O histórico não pôde ser atualizado; confira as pastas antes de tentar de novo.';
  if (untried) summary += ' Ainda por restaurar: ' + files(untried) + '.';
  if (failure) summary += ' Parou antes do fim: ' + failure;
  return summary;
}
