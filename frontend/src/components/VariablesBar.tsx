import { Braces, Plus, X } from 'lucide-react';
import type { Variable } from '../types/demo';
import { uid } from '../lib/demo';

interface Props {
  variables: Variable[];
  onChange: (vars: Variable[]) => void;
}

export default function VariablesBar({ variables, onChange }: Props) {
  const update = (id: string, patch: Partial<Variable>) =>
    onChange(variables.map((v) => (v.id === id ? { ...v, ...patch } : v)));

  const keys = variables.map((v) => v.key.trim()).filter(Boolean);
  const duplicates = new Set(keys.filter((k, i) => keys.indexOf(k) !== i));

  return (
    <section className="space-y-2 border-b border-slate-800 p-4">
      <div className="flex items-center justify-between">
        <h2 className="panel-title flex items-center gap-1.5">
          <Braces className="h-3.5 w-3.5" /> Variables
        </h2>
        <button className="btn-secondary px-2 py-1 text-xs" onClick={() => onChange([...variables, { id: uid(), key: '', value: '' }])}>
          <Plus className="h-3.5 w-3.5" /> Add
        </button>
      </div>
      {variables.length === 0 ? (
        <p className="text-xs text-slate-500">
          Define values like <code className="text-blue-300">company_name</code> and reference them in steps as{' '}
          <code className="text-blue-300">{'{{company_name}}'}</code>.
        </p>
      ) : (
        <div className="space-y-1.5">
          {variables.map((v) => (
            <div key={v.id} className="flex items-center gap-1.5">
              <input
                className={`input w-2/5 font-mono text-xs ${duplicates.has(v.key.trim()) ? 'border-rose-500' : ''}`}
                placeholder="name"
                value={v.key}
                onChange={(e) => update(v.id, { key: e.target.value.replace(/[^\w.-]/g, '_') })}
                aria-label="Variable name"
              />
              <input
                className="input flex-1"
                placeholder="value"
                value={v.value}
                onChange={(e) => update(v.id, { value: e.target.value })}
                aria-label={`Value for ${v.key || 'variable'}`}
              />
              <button className="icon-btn" onClick={() => onChange(variables.filter((x) => x.id !== v.id))} title="Remove variable">
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
