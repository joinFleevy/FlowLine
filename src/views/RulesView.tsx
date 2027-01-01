import { useEffect, useRef, useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { Switch } from '../components/Switch';
import { displayTarget, formatDuration } from '../lib/format';
import type { AppStat, BlockPolicy, Category, ContextClassification, MatchType, Mode, ProjectItem, Rule } from '../types/flowline';

const PROJECT_COLORS = ['#10B981', '#60A5FA', '#C084FC', '#FBBF24', '#F87171', '#2DD4BF', '#F472B6', '#FB923C'];

interface RulesViewProps {
  refreshTick: number;
  onRefresh: () => void;
}

export function RulesView({ refreshTick, onRefresh }: RulesViewProps) {
  const [tab, setTab] = useState<'observed' | 'rules' | 'learned' | 'projects'>('observed');
  const [observed, setObserved] = useState<AppStat[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [learned, setLearned] = useState<ContextClassification[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState<number | undefined>(undefined);
  const [projName, setProjName] = useState('');
  const [projColor, setProjColor] = useState(PROJECT_COLORS[0]);
  const [projPatterns, setProjPatterns] = useState('');
  const [projIsWork, setProjIsWork] = useState(true);

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const projectDialogRef = useRef<HTMLDialogElement | null>(null);
  const [matchType, setMatchType] = useState<MatchType>('url_path');
  const [pattern, setPattern] = useState('');
  const [domainScope, setDomainScope] = useState('');
  const [categoryId, setCategoryId] = useState<number>(1);
  const [mode, setMode] = useState<Mode>('focus');
  const [blockPolicy, setBlockPolicy] = useState<BlockPolicy>('never');

  useEffect(() => {
    window.flowline.getObservedApps().then(setObserved);
    window.flowline.getRules().then(setRules);
    window.flowline.getContextClassifications().then(setLearned);
    window.flowline.getProjects().then(setProjects);
    window.flowline.getCategories().then((cats) => {
      setCategories(cats);
      if (cats.length > 0) setCategoryId((prev) => prev || cats[0].id);
    });
  }, [refreshTick]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (modalOpen && !dlg.open) dlg.showModal();
    else if (!modalOpen && dlg.open) dlg.close();
  }, [modalOpen]);

  useEffect(() => {
    const dlg = projectDialogRef.current;
    if (!dlg) return;
    if (projectModalOpen && !dlg.open) dlg.showModal();
    else if (!projectModalOpen && dlg.open) dlg.close();
  }, [projectModalOpen]);

  const q = search.trim().toLowerCase();
  const filteredObserved = observed.filter(
    (a) =>
      !q ||
      a.app_name.toLowerCase().includes(q) ||
      (a.domain ?? '').toLowerCase().includes(q) ||
      a.category_name.toLowerCase().includes(q),
  );
  const filteredRules = rules.filter(
    (r) =>
      !q ||
      r.pattern.toLowerCase().includes(q) ||
      (r.domain_scope ?? '').toLowerCase().includes(q) ||
      (r.category_name ?? '').toLowerCase().includes(q),
  );
  const filteredLearned = learned.filter(
    (c) =>
      !q ||
      c.item_title.toLowerCase().includes(q) ||
      c.target_key.toLowerCase().includes(q) ||
      (c.reason ?? '').toLowerCase().includes(q),
  );
  const filteredProjects = projects.filter(
    (p) =>
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.patterns.some((pat) => pat.toLowerCase().includes(q)),
  );

  const openNewProject = () => {
    setEditingProjectId(undefined);
    setProjName('');
    setProjColor(PROJECT_COLORS[projects.length % PROJECT_COLORS.length]);
    setProjPatterns('');
    setProjIsWork(true);
    setProjectModalOpen(true);
  };

  const openEditProject = (p: ProjectItem) => {
    setEditingProjectId(p.id);
    setProjName(p.name);
    setProjColor(p.color);
    setProjPatterns(p.patterns.join(', '));
    setProjIsWork(p.is_work === 1);
    setProjectModalOpen(true);
  };

  const saveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projName.trim()) return;
    const patterns = projPatterns
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    await window.flowline.upsertProject({
      id: editingProjectId,
      name: projName.trim(),
      color: projColor,
      patterns,
      is_work: projIsWork ? 1 : 0,
    });
    setProjectModalOpen(false);
    onRefresh();
  };

  const updateObserved = async (
    item: AppStat,
    patch: Partial<{ category_id: number; mode: Mode; block_policy: BlockPolicy }>,
  ) => {
    await window.flowline.upsertRule({
      match_type: item.domain ? 'domain' : 'app',
      pattern: item.domain ? item.domain : item.app_name,
      category_id: patch.category_id ?? item.category_id ?? categories[0]?.id ?? 1,
      mode: patch.mode ?? (item.mode === 'idle' ? 'neutral' : item.mode),
      block_policy: patch.block_policy ?? item.block_policy,
    });
    onRefresh();
  };

  const updateRule = async (
    r: Rule,
    patch: Partial<{ category_id: number; mode: Mode; block_policy: BlockPolicy }>,
  ) => {
    await window.flowline.upsertRule({
      id: r.id,
      match_type: r.match_type,
      pattern: r.pattern,
      domain_scope: r.domain_scope,
      category_id: patch.category_id ?? r.category_id,
      mode: patch.mode ?? r.mode,
      block_policy: patch.block_policy ?? r.block_policy,
      priority: r.priority,
    });
    onRefresh();
  };

  const handleCategoryChange = (item: AppStat, nextCatId: number) => {
    const cat = categories.find((c) => c.id === nextCatId);
    const nextMode = cat ? cat.default_mode : (item.mode === 'idle' ? 'neutral' : item.mode);
    const nextBlock: BlockPolicy = cat?.slug === 'distractions' ? 'focus_only' : item.block_policy;
    updateObserved(item, { category_id: nextCatId, mode: nextMode, block_policy: nextBlock });
  };

  const handleRuleCategoryChange = (r: Rule, nextCatId: number) => {
    const cat = categories.find((c) => c.id === nextCatId);
    const nextMode = cat ? cat.default_mode : r.mode;
    const nextBlock: BlockPolicy = cat?.slug === 'distractions' ? 'focus_only' : r.block_policy;
    updateRule(r, { category_id: nextCatId, mode: nextMode, block_policy: nextBlock });
  };

  const createRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pattern.trim()) return;
    await window.flowline.upsertRule({
      match_type: matchType,
      pattern: pattern.trim(),
      domain_scope: matchType === 'title_keyword' && domainScope.trim() ? domainScope.trim() : null,
      category_id: categoryId,
      mode,
      block_policy: blockPolicy,
    });
    setPattern('');
    setDomainScope('');
    setModalOpen(false);
    onRefresh();
  };

  return (
    <div className="max-w-[1040px] mx-auto flex flex-col gap-4">
      <p className="text-[13px] text-[#8A99A0]">
        Control how apps, domains, URL paths (like <code className="text-[#EDF2F4]">instagram.com/direct</code> vs <code className="text-[#EDF2F4]">instagram.com/reels</code>), and AI-learned pages are classified.
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 bg-[#0F1316] border border-white/[0.06] rounded-xl p-1">
          <button
            type="button"
            onClick={() => setTab('observed')}
            className={`px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              tab === 'observed' ? 'bg-[#10B981] text-[#04150E] font-semibold' : 'text-[#8A99A0] hover:text-[#EDF2F4]'
            }`}
          >
            Observed Apps ({observed.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              tab === 'rules' ? 'bg-[#10B981] text-[#04150E] font-semibold' : 'text-[#8A99A0] hover:text-[#EDF2F4]'
            }`}
          >
            All Rules ({rules.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('learned')}
            className={`px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              tab === 'learned' ? 'bg-[#10B981] text-[#04150E] font-semibold' : 'text-[#8A99A0] hover:text-[#EDF2F4]'
            }`}
          >
            Learned Items ({learned.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('projects')}
            className={`px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              tab === 'projects' ? 'bg-[#10B981] text-[#04150E] font-semibold' : 'text-[#8A99A0] hover:text-[#EDF2F4]'
            }`}
          >
            Projects ({projects.length})
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search app, domain, project..."
            className="w-60 px-3 py-1.5 rounded-xl bg-[#0F1315] border border-white/[0.08] text-[12px] text-[#EEF2F3] placeholder-[#5F6D72]"
          />
          {tab === 'projects' ? (
            <button
              type="button"
              onClick={openNewProject}
              className="btn-brand flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[12px] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Project
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="btn-brand flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[12px] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Rule
            </button>
          )}
        </div>
      </div>

      <div className="panel-surface overflow-hidden">
        <div className="table-wrapper max-h-[calc(100vh-200px)]" tabIndex={0} role="region" aria-label="Apps and rules table">
          {tab === 'observed' && (
            <table className="data-table responsive-stack">
              <thead>
                <tr>
                  <th>App / Website</th>
                  <th>Last 30 days</th>
                  <th>Category</th>
                  <th>Impact</th>
                  <th>Blocker</th>
                </tr>
              </thead>
              <tbody>
                {filteredObserved.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center text-[#8D9A9E] py-10">
                      Observed apps populate here automatically as Flowline tracks your activity.
                    </td>
                  </tr>
                ) : (
                  filteredObserved.map((item) => (
                    <tr key={item.key}>
                      <td data-label="App / Domain" className="font-medium text-[#EEF2F3]">
                        {displayTarget(item.app_name, item.domain)}
                      </td>
                      <td data-label="Time (30d)" className="tabular-nums text-[#8D9A9E]">
                        {formatDuration(item.total_ms)}
                      </td>
                      <td data-label="Category">
                        <select
                          value={item.category_id ?? ''}
                          onChange={(e) => handleCategoryChange(item, Number(e.target.value))}
                          className="px-2.5 py-1 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[12px] text-[#EEF2F3]"
                        >
                          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </td>
                      <td data-label="Impact">
                        <select
                          value={item.mode === 'idle' ? 'neutral' : item.mode}
                          onChange={(e) => updateObserved(item, { mode: e.target.value as Mode })}
                          className="px-2.5 py-1 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[12px] text-[#EDF2F4]"
                        >
                          <option value="focus">Productive</option>
                          <option value="neutral">Neutral</option>
                          <option value="distraction">Distracting</option>
                        </select>
                      </td>
                      <td data-label="Blocker">
                        <select
                          value={item.block_policy}
                          onChange={(e) => updateObserved(item, { block_policy: e.target.value as BlockPolicy })}
                          className="px-2.5 py-1 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[12px] text-[#EDF2F4]"
                        >
                          <option value="never">Never</option>
                          <option value="focus_only">During Focus</option>
                          <option value="always">Always</option>
                        </select>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
          {tab === 'rules' && (
            <table className="data-table responsive-stack">
              <thead>
                <tr>
                  <th>Pattern</th>
                  <th>Match</th>
                  <th>Category</th>
                  <th>Impact</th>
                  <th>Blocker</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredRules.map((r) => (
                  <tr key={r.id}>
                    <td data-label="Pattern" className="font-medium text-[#EEF2F3]">
                      {r.pattern}
                      {r.domain_scope && <span className="ml-2 text-[11px] text-[#8D9A9E]">on {r.domain_scope}</span>}
                    </td>
                    <td data-label="Type" className="text-[#8A99A0] text-[12px]">
                      {r.match_type === 'url_path'
                        ? 'URL Path'
                        : r.match_type === 'title_keyword'
                          ? 'Title Keyword'
                          : r.match_type === 'domain'
                            ? 'Domain'
                            : 'App'}
                    </td>
                    <td data-label="Category">
                      <select
                        value={r.category_id}
                        onChange={(e) => handleRuleCategoryChange(r, Number(e.target.value))}
                        className="px-2.5 py-1 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[12px] text-[#EEF2F3]"
                      >
                        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </td>
                    <td data-label="Impact">
                      <select
                        value={r.mode}
                        onChange={(e) => updateRule(r, { mode: e.target.value as Mode })}
                        className="px-2.5 py-1 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[12px] text-[#EDF2F4]"
                      >
                        <option value="focus">Productive</option>
                        <option value="neutral">Neutral</option>
                        <option value="distraction">Distracting</option>
                      </select>
                    </td>
                    <td data-label="Blocker">
                      <select
                        value={r.block_policy}
                        onChange={(e) => updateRule(r, { block_policy: e.target.value as BlockPolicy })}
                        className="px-2.5 py-1 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[12px] text-[#EDF2F4]"
                      >
                        <option value="never">Never</option>
                        <option value="focus_only">During Focus</option>
                        <option value="always">Always</option>
                      </select>
                    </td>
                    <td data-label="Actions" style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={() => window.flowline.deleteRule(r.id).then(onRefresh)}
                        className="p-1.5 rounded-lg text-[#8D9A9E] hover:text-[#FB7185] hover:bg-[#F43F5E]/10 cursor-pointer"
                        aria-label={`Delete rule ${r.pattern}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {tab === 'learned' && (
            <table className="data-table responsive-stack">
              <thead>
                <tr>
                  <th>Page / Video / Chat</th>
                  <th>Site / App</th>
                  <th>Source</th>
                  <th>Impact</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredLearned.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center text-[#8A99A0] py-10">
                      Specific videos, chats, and pages you flip (or AI classifies on dual-use sites) appear here.
                    </td>
                  </tr>
                ) : (
                  filteredLearned.map((item) => {
                    const isDomain = item.target_key.startsWith('domain:');
                    const target = item.target_key.replace(/^(domain|app):/, '');
                    return (
                      <tr key={item.id}>
                        <td data-label="Item" className="font-medium text-[#EDF2F4]">
                          <div className="truncate max-w-[340px]" title={item.item_title}>{item.item_title}</div>
                          {item.reason && <div className="text-[11px] text-[#8A99A0]">{item.reason}</div>}
                        </td>
                        <td data-label="Site / App" className="text-[#8A99A0] text-[12px]">{target}</td>
                        <td data-label="Source" className="text-[12px] text-[#8A99A0]">
                          {item.source === 'ai' ? 'AI (cached)' : 'Manual'}
                        </td>
                        <td data-label="Impact">
                          <select
                            value={item.mode}
                            onChange={async (e) => {
                              await window.flowline.setContextOverride({
                                app_name: isDomain ? 'chrome.exe' : target,
                                domain: isDomain ? target : null,
                                title: item.item_title,
                                mode: e.target.value as Mode,
                              });
                              onRefresh();
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[12px] text-[#EDF2F4]"
                          >
                            <option value="focus">Productive</option>
                            <option value="neutral">Neutral</option>
                            <option value="distraction">Distracting</option>
                          </select>
                        </td>
                        <td data-label="Actions" style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            onClick={() => window.flowline.deleteContextClassification(item.id).then(onRefresh)}
                            className="p-1.5 rounded-lg text-[#8A99A0] hover:text-[#F87171] hover:bg-[#F87171]/10 cursor-pointer"
                            aria-label={`Remove learned classification for ${item.item_title}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
          {tab === 'projects' && (
            <table className="data-table responsive-stack">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Match Patterns</th>
                  <th>Work Tagging</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredProjects.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-center text-[#8A99A0] py-10">
                      Add client or repo projects (e.g. <code className="text-[#EDF2F4]">my-app, *.sslip.io</code>) to see Time by Project in Reports.
                    </td>
                  </tr>
                ) : (
                  filteredProjects.map((p) => (
                    <tr key={p.id}>
                      <td data-label="Project" className="font-medium text-[#EDF2F4]">
                        <span className="inline-flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                          {p.name}
                        </span>
                      </td>
                      <td data-label="Patterns" className="text-[12px] text-[#8A99A0]">
                        {p.patterns.join(', ') || 'No patterns'}
                      </td>
                      <td data-label="Work Tagging" className="text-[12px] text-[#C8D3D6]">
                        {p.is_work === 1 ? 'Counts as Productive' : 'Track only'}
                      </td>
                      <td data-label="Actions" style={{ textAlign: 'right' }}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditProject(p)}
                            className="p-1.5 rounded-lg text-[#8A99A0] hover:text-[#EDF2F4] hover:bg-white/[0.06] cursor-pointer"
                            aria-label={`Edit project ${p.name}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => window.flowline.deleteProject(p.id).then(onRefresh)}
                            className="p-1.5 rounded-lg text-[#8A99A0] hover:text-[#F87171] hover:bg-[#F87171]/10 cursor-pointer"
                            aria-label={`Delete project ${p.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <dialog ref={projectDialogRef} aria-labelledby="project-modal-title" onCancel={(e) => { e.preventDefault(); setProjectModalOpen(false); }}>
        <form onSubmit={saveProject} className="panel-surface p-6 flex flex-col gap-4 shadow-2xl">
          <div className="flex items-center justify-between">
            <h1 id="project-modal-title" className="text-[17px] font-semibold text-[#EEF2F3]">
              {editingProjectId ? 'Edit Project' : 'Add Project'}
            </h1>
            <button
              type="button"
              onClick={() => setProjectModalOpen(false)}
              className="p-1 rounded-lg text-[#8D9A9E] hover:text-[#EEF2F3] cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <label className="text-[12px] text-[#8A99A0] flex flex-col gap-1">
            Project / Client Name
            <input
              autoFocus
              required
              type="text"
              value={projName}
              onChange={(e) => setProjName(e.target.value)}
              placeholder="e.g. Acme Client"
              className="px-3 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[#EDF2F4] text-[13px]"
            />
          </label>

          <label className="text-[12px] text-[#8A99A0] flex flex-col gap-1">
            Patterns (comma-separated domains, wildcards, window titles, or repo names)
            <textarea
              required
              rows={3}
              value={projPatterns}
              onChange={(e) => setProjPatterns(e.target.value)}
              placeholder="acme.com, *.sslip.io, acme-web"
              className="px-3 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[#EDF2F4] text-[13px] resize-none"
            />
          </label>

          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-1.5">
              {PROJECT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setProjColor(c)}
                  className={`w-6 h-6 rounded-full cursor-pointer border-2 ${
                    projColor === c ? 'border-white' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                  aria-label={`Color ${c}`}
                />
              ))}
            </div>
            <div className="flex items-center gap-2 text-[12px] text-[#C8D3D6]">
              <Switch checked={projIsWork} onChange={setProjIsWork} label="Count unmatched URLs as Productive" />
              <span>Count as Productive</span>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setProjectModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-[13px] text-[#D8E1E3] cursor-pointer"
            >
              Cancel
            </button>
            <button type="submit" className="btn-brand px-4 py-2 rounded-xl text-[13px] cursor-pointer">
              Save Project
            </button>
          </div>
        </form>
      </dialog>

      <dialog ref={dialogRef} aria-labelledby="add-rule-title" onCancel={(e) => { e.preventDefault(); setModalOpen(false); }}>
        <form onSubmit={createRule} className="panel-surface p-6 flex flex-col gap-4 shadow-2xl">
          <div className="flex items-center justify-between">
            <h1 id="add-rule-title" className="text-[17px] font-semibold text-[#EEF2F3]">Add Categorization Rule</h1>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="p-1 rounded-lg text-[#8D9A9E] hover:text-[#EEF2F3] cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <label className="text-[12px] text-[#8A99A0] flex flex-col gap-1">
            Match Type
            <select
              value={matchType}
              onChange={(e) => setMatchType(e.target.value as MatchType)}
              className="px-3 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[#EDF2F4] text-[13px]"
            >
              <option value="url_path">URL path (e.g. instagram.com/direct, youtube.com/shorts)</option>
              <option value="domain">Website domain (e.g. reddit.com)</option>
              <option value="app">Desktop app (e.g. Discord.exe)</option>
              <option value="title_keyword">Window title keyword override (e.g. tutorial)</option>
            </select>
          </label>

          <label className="text-[12px] text-[#8A99A0] flex flex-col gap-1">
            Pattern
            <input
              autoFocus
              required
              type="text"
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              placeholder={
                matchType === 'url_path'
                  ? 'instagram.com/direct'
                  : matchType === 'domain'
                    ? 'example.com'
                    : matchType === 'app'
                      ? 'MyApp.exe'
                      : 'tutorial'
              }
              className="px-3 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[#EDF2F4] text-[13px]"
            />
          </label>

          {matchType === 'title_keyword' && (
            <label className="text-[12px] text-[#8D9A9E] flex flex-col gap-1">
              Limit to domain (optional)
              <input
                type="text"
                value={domainScope}
                onChange={(e) => setDomainScope(e.target.value)}
                placeholder="youtube.com"
                className="px-3 py-2 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[#EEF2F3] text-[13px]"
              />
            </label>
          )}

          <div className="grid grid-cols-3 gap-3">
            <label className="text-[12px] text-[#8D9A9E] flex flex-col gap-1">
              Category
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(Number(e.target.value))}
                className="px-2.5 py-2 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[#EEF2F3] text-[12px]"
              >
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="text-[12px] text-[#8A99A0] flex flex-col gap-1">
              Impact
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as Mode)}
                className="px-2.5 py-2 rounded-lg bg-[#0D1114] border border-white/[0.1] text-[#EDF2F4] text-[12px]"
              >
                <option value="focus">Productive</option>
                <option value="neutral">Neutral</option>
                <option value="distraction">Distracting</option>
              </select>
            </label>
            <label className="text-[12px] text-[#8D9A9E] flex flex-col gap-1">
              Blocker
              <select
                value={blockPolicy}
                onChange={(e) => setBlockPolicy(e.target.value as BlockPolicy)}
                className="px-2.5 py-2 rounded-lg bg-[#0E1214] border border-white/[0.1] text-[#EEF2F3] text-[12px]"
              >
                <option value="never">Never</option>
                <option value="focus_only">Focus Only</option>
                <option value="always">Always</option>
              </select>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-[13px] text-[#D8E1E3] cursor-pointer"
            >
              Cancel
            </button>
            <button type="submit" className="btn-brand px-4 py-2 rounded-xl text-[13px] cursor-pointer">
              Save Rule
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
