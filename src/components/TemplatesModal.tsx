import { FormEvent, useState } from "react";
import { SampleTemplate, TestDetails } from "../types";

interface TemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  templates: SampleTemplate[];
  storageError: string | null;
  currentDetails: TestDetails;
  onCreateTemplate: (name: string, includeLabDefaults: boolean) => void;
  onRenameTemplate: (id: string, newName: string) => void;
  onDuplicateTemplate: (id: string) => void;
  onDeleteTemplate: (id: string) => void;
  onApplyTemplate: (template: SampleTemplate) => void;
}

export default function TemplatesModal({
  isOpen,
  onClose,
  templates,
  storageError,
  currentDetails,
  onCreateTemplate,
  onRenameTemplate,
  onDuplicateTemplate,
  onDeleteTemplate,
  onApplyTemplate,
}: TemplatesModalProps) {
  const [newName, setNewName] = useState("");
  const [includeLabDefaults, setIncludeLabDefaults] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreateTemplate(trimmed, includeLabDefaults);
    setNewName("");
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="templates-modal-title"
    >
      <div className="bg-[#141820] border border-[#f59e0b]/70 rounded-xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl">
        <div className="px-5 py-4 border-b border-[#2d3748] flex items-center justify-between">
          <div>
            <h2
              id="templates-modal-title"
              className="text-base font-bold text-white uppercase tracking-wider"
            >
              Reusable Test Setup Templates
            </h2>
            <p className="text-xs font-mono text-slate-400 mt-0.5">
              Saves material, sieve stack, target profile &amp; lab defaults — never weights, sample IDs, dates, notes, or signatures.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close templates dialog"
            className="text-slate-400 hover:text-white px-2 py-1"
          >
            ✕
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-5 text-xs">
          {storageError && (
            <div className="bg-red-950/50 border border-red-500/60 rounded p-3 font-mono text-red-200">
              {storageError}
            </div>
          )}

          {/* Save current setup as template */}
          <form
            onSubmit={handleCreate}
            className="bg-[#0f131a] border border-[#2d3748] rounded-lg p-4 space-y-3"
          >
            <div className="font-mono font-bold text-[#f59e0b]">
              Save Current Configuration as Template ({currentDetails.aggregateType})
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Template name (e.g. RMC Plant 20mm Graded)"
                className="flex-1 bg-[#141820] border border-[#2d3748] focus:border-[#f59e0b] rounded px-3 py-2 text-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newName.trim()}
                className="px-4 py-2 rounded bg-[#f59e0b] hover:bg-[#d97706] disabled:bg-[#2d3748] disabled:text-slate-400 text-black font-semibold font-mono whitespace-nowrap"
              >
                Save Setup
              </button>
            </div>
            <label className="inline-flex items-center gap-2 font-mono text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeLabDefaults}
                onChange={(e) => setIncludeLabDefaults(e.target.checked)}
                className="accent-[#f59e0b]"
              />
              Include optional lab agency, project, source &amp; default sample mass
            </label>
          </form>

          {/* Saved Templates List */}
          <div className="space-y-3">
            <div className="font-mono font-semibold text-slate-300">
              Saved Setups ({templates.length})
            </div>
            {templates.length === 0 ? (
              <div className="text-center py-8 bg-[#0f131a] border border-[#2d3748] rounded-lg text-slate-400 font-mono">
                No templates saved yet. Save your active material &amp; target setup above.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {templates.map((tpl) => (
                  <li
                    key={tpl.id}
                    className="bg-[#0f131a] border border-[#2d3748] rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 flex-1 min-w-0">
                      {editingId === tpl.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            className="bg-[#141820] border border-[#f59e0b] rounded px-2 py-1 text-white text-xs w-full"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (editingName.trim()) {
                                onRenameTemplate(tpl.id, editingName.trim());
                              }
                              setEditingId(null);
                            }}
                            className="px-2 py-1 rounded bg-[#f59e0b] text-black font-mono font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-2 py-1 rounded bg-[#232840] text-slate-300 font-mono"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="font-bold text-white truncate">{tpl.name}</div>
                      )}
                      <div className="font-mono text-[11px] text-slate-400">
                        {tpl.aggregateType} · {tpl.sieveIds.length} sieves
                        {tpl.optionalLabDefaults?.defaultSampleWeight
                          ? ` · Default ${tpl.optionalLabDefaults.defaultSampleWeight} g`
                          : ""}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onApplyTemplate(tpl)}
                        className="px-2.5 py-1.5 rounded bg-[#f59e0b] hover:bg-[#d97706] text-black font-mono font-semibold"
                      >
                        Apply
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(tpl.id);
                          setEditingName(tpl.name);
                        }}
                        className="px-2.5 py-1.5 rounded bg-[#232840] hover:bg-[#2d3748] text-slate-200 border border-[#2d3748] font-mono"
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        onClick={() => onDuplicateTemplate(tpl.id)}
                        className="px-2.5 py-1.5 rounded bg-[#232840] hover:bg-[#2d3748] text-slate-200 border border-[#2d3748] font-mono"
                      >
                        Duplicate
                      </button>

                      {confirmDeleteId === tpl.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteTemplate(tpl.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-2.5 py-1.5 rounded bg-red-600 text-white font-mono font-semibold"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 rounded bg-[#232840] text-slate-300 font-mono"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(tpl.id)}
                          className="px-2.5 py-1.5 rounded border border-red-900/50 text-red-400 hover:bg-red-900/30 font-mono"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#2d3748] text-[11px] font-mono text-slate-400 bg-[#0f131a] rounded-b-xl">
          Templates are stored locally in your browser&apos;s localStorage. Clearing site data removes saved templates; completed test records remain in Archives.
        </div>
      </div>
    </div>
  );
}
