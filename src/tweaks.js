import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { RequestError } from './errors.js';
import { createRegistry } from './registry.js';

const value = (key, name, type, data) => Object.freeze({ key, name, type, data });
const nextSignIn = 'Passa a valer depois que você sair da conta do Windows e entrar de novo.';

/** Preferences of the current user. */
export const tweakDefinitions = Object.freeze([
  {
    id: 'mouse',
    label: 'Desligar a aceleração do mouse',
    purpose: 'Faz o cursor andar na mesma proporção da mão, sem acelerar nos movimentos rápidos.',
    expect: 'É uma preferência de uso, comum em jogos de mira. Não deixa o computador mais rápido.',
    caution: 'O cursor pode parecer lento ou estranho até você se acostumar.',
    applies: nextSignIn,
    values: [
      value('Control Panel\\Mouse', 'MouseSpeed', 'String', '0'),
      value('Control Panel\\Mouse', 'MouseThreshold1', 'String', '0'),
      value('Control Panel\\Mouse', 'MouseThreshold2', 'String', '0'),
    ],
  },
  {
    id: 'keyboard',
    label: 'Repetição de teclas no máximo',
    purpose: 'Ao segurar uma tecla, a repetição começa antes e corre mais rápido.',
    expect: 'Muda só o ritmo da repetição. Não reduz o atraso de um toque normal.',
    caution: 'Quem demora a soltar as teclas pode digitar letras repetidas.',
    applies: nextSignIn,
    values: [
      value('Control Panel\\Keyboard', 'KeyboardDelay', 'String', '0'),
      value('Control Panel\\Keyboard', 'KeyboardSpeed', 'String', '31'),
    ],
  },
  {
    id: 'transparency',
    label: 'Desligar a transparência',
    purpose: 'Deixa a barra de tarefas e os menus com fundo sólido.',
    expect: 'Alivia um pouco o vídeo em máquinas fracas; na maioria a diferença não é percebida.',
    caution: 'Muda apenas a aparência.',
    applies: 'Se não mudar na hora, saia da conta do Windows e entre de novo.',
    values: [value('Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', 'EnableTransparency', 'DWord', 0)],
  },
  {
    id: 'animations',
    label: 'Desligar animações de janelas e da barra',
    purpose: 'Janelas e ícones da barra de tarefas mudam sem efeito de movimento.',
    expect: 'Dá sensação de resposta mais rápida. Não aumenta o desempenho de programas.',
    caution: 'As transições ficam secas.',
    applies: nextSignIn,
    values: [
      value('Control Panel\\Desktop\\WindowMetrics', 'MinAnimate', 'String', '0'),
      value('Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', 'TaskbarAnimations', 'DWord', 0),
    ],
  },
]);

const unreadable = () => new RequestError('O arquivo com os valores anteriores está ilegível. Nada foi mudado.', 409);

export function memoryBackups(initial = {}) {
  let saved = initial;
  return { load: async () => saved, save: async (next) => { saved = next; } };
}

/** Previous values on disk. An unreadable file is left untouched: it may be the only way back. */
export function jsonStore(path) {
  async function load() {
    let content;
    try {
      content = await readFile(path, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return {};
      throw error;
    }
    try {
      const saved = JSON.parse(content);
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) return saved;
    } catch {
      // Reported below without changing the file.
    }
    throw unreadable();
  }

  async function save(saved) {
    const draft = path + '.' + randomUUID() + '.novo';
    await mkdir(dirname(path), { recursive: true });
    const file = await open(draft, 'wx');
    try {
      await file.writeFile(JSON.stringify(saved, null, 2));
      // On disk before it takes the place of the previous file.
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(draft, path);
  }

  return { load, save };
}

const checks = {
  String: (data) => typeof data === 'string',
  ExpandString: (data) => typeof data === 'string',
  DWord: (data) => Number.isInteger(data) && data >= -(2 ** 31) && data < 2 ** 31,
  QWord: (data) => typeof data === 'string' && /^-?\d{1,19}$/.test(data),
  Binary: (data) => typeof data === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(data),
  MultiString: (data) => Array.isArray(data) && data.every((item) => typeof item === 'string'),
};

const isPrevious = (previous) => Boolean(previous) && (previous.exists === false ||
  (previous.exists === true && Object.hasOwn(checks, previous.type) && checks[previous.type](previous.data)));

const same = (first, second) => first.exists === second.exists &&
  (!first.exists || (first.type === second.type && JSON.stringify(first.data) === JSON.stringify(second.data)));

const wanted = ({ type, data }) => ({ exists: true, type, data });

/** The change that puts one value of a definition into a given condition. */
const change = ({ key, name }, condition) => (condition.exists
  ? { key, name, type: condition.type, data: condition.data }
  : { key, name, remove: true });

/** Previous values of one tweak, in the order of its definition. Keys come from the code, never from the file. */
function previousOf(tweak, entry) {
  return tweak.values.map((target) => {
    const found = Array.isArray(entry?.values) &&
      entry.values.find((item) => item?.key === target.key && item?.name === target.name);
    if (!found || !isPrevious(found.previous)) throw unreadable();
    return found.previous;
  });
}

const without = (saved, id) => Object.fromEntries(Object.entries(saved).filter(([key]) => key !== id));

// Saved values that could not all go back are kept aside, in case they are needed by hand.
const archiveLimit = 20;
const archive = (saved, id) => ({
  ...without(saved, id),
  anteriores: [...(Array.isArray(saved.anteriores) ? saved.anteriores : []), saved[id]].slice(-archiveLimit),
});

/** Applies reversible preferences: saves what was there, writes, checks, and can put it back. */
export function createTweaks({ registry = createRegistry(), store = memoryBackups(), definitions = tweakDefinitions } = {}) {
  function find(id) {
    const tweak = definitions.find((candidate) => candidate.id === id);
    if (!tweak) throw new RequestError('Ajuste indisponível.', 404);
    return tweak;
  }

  async function matches(values, conditions) {
    const current = await registry.read(values);
    return current.every((condition, index) => same(condition, conditions[index]));
  }

  async function list() {
    let saved = {};
    let warning = '';
    try {
      saved = await store.load();
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      warning = error.message;
    }
    const current = await registry.read(definitions.flatMap((tweak) => tweak.values));
    let offset = 0;
    const items = definitions.map((tweak) => {
      const found = current.slice(offset, offset += tweak.values.length);
      const on = tweak.values.filter((target, index) => same(found[index], wanted(target))).length;
      const { id, label, purpose, expect, caution, applies, values } = tweak;
      return {
        id, label, purpose, expect, caution, applies,
        state: on === values.length ? 'on' : on ? 'partial' : 'off',
        canUndo: Object.hasOwn(saved, id),
        changes: values.map((target, index) => ({
          place: 'HKCU\\' + target.key + ' › ' + target.name,
          current: found[index].exists ? String(found[index].data) : 'não definido',
          target: String(target.data),
        })),
      };
    });
    return { items, warning };
  }

  /** Writes and reads back. On failure the values that were there are put back. */
  async function writeChecked(tweak, before, after) {
    try {
      await registry.write(tweak.values.map((target, index) => change(target, after[index])));
      if (await matches(tweak.values, after)) return true;
    } catch {
      // Handled by the rollback below.
    }
    return registry.write(tweak.values.map((target, index) => change(target, before[index])))
      .then(() => matches(tweak.values, before))
      .catch(() => false)
      .then((restored) => {
        if (restored) return false;
        throw new RequestError('Não foi possível confirmar a mudança. Use Desfazer para voltar ao valor guardado.', 422);
      });
  }

  async function apply({ id } = {}) {
    const tweak = find(id);
    const saved = await store.load();
    const current = await registry.read(tweak.values);
    const targets = tweak.values.map(wanted);
    if (current.every((condition, index) => same(condition, targets[index]))) {
      throw new RequestError('Este ajuste já está como o app deixaria.', 409);
    }
    const earlier = Object.hasOwn(saved, id) ? previousOf(tweak, saved[id]) : null;
    // A value the app already changed keeps the first one it replaced.
    const values = tweak.values.map(({ key, name }, index) => ({
      key, name, previous: earlier && same(current[index], targets[index]) ? earlier[index] : current[index],
    }));
    try {
      await store.save({ ...saved, [id]: { appliedAt: new Date().toISOString(), values } });
    } catch {
      throw new RequestError('Não foi possível guardar o valor anterior. Nada foi mudado.', 422);
    }
    if (!await writeChecked(tweak, current, targets)) {
      // If this fails, a saved entry is left over, which is harmless.
      await store.save(saved).catch(() => {});
      throw new RequestError('O Windows não aceitou a mudança. Os valores anteriores foram recolocados.', 422);
    }
    return { applied: true };
  }

  async function undo({ id } = {}) {
    const tweak = find(id);
    const saved = await store.load();
    if (!Object.hasOwn(saved, id)) throw new RequestError('Não há valor guardado para este ajuste.', 404);
    const previous = previousOf(tweak, saved[id]);
    const current = await registry.read(tweak.values);
    const originals = [];
    // Only what is still as the app left it goes back; later changes made elsewhere stay.
    const after = tweak.values.map((target, index) => {
      if (same(current[index], wanted(target))) return previous[index];
      if (!same(current[index], previous[index])) {
        const before = previous[index].exists ? String(previous[index].data) : 'não definido';
        originals.push('HKCU\\' + target.key + ' › ' + target.name + ': ' + before);
      }
      return current[index];
    });
    if (!await writeChecked(tweak, current, after)) {
      throw new RequestError('O Windows não aceitou a mudança. O valor guardado continua disponível.', 422);
    }
    try {
      await store.save(originals.length ? archive(saved, id) : without(saved, id));
    } catch {
      throw new RequestError('Os valores voltaram, mas não foi possível atualizar o arquivo de valores guardados.', 422);
    }
    return { undone: true, kept: originals.length, originals };
  }

  return { list, apply, undo };
}
