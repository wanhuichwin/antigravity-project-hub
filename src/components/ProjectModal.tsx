import React, { useState, useEffect } from 'react';
import { X, FolderOpen, Sparkles } from 'lucide-react';
import type { Project } from '../types';
import { PROJECT_COLORS, PROJECT_ICONS } from '../utils';
import { ProjectIcon } from './ProjectIcon';

interface ProjectModalProps {
  open: boolean;
  editingProject: Project | null;
  onClose: () => void;
  onSave: (payload: {
    name: string;
    description: string;
    color: string;
    icon: string;
    workspacePath: string;
    systemHint: string;
  }) => Promise<void>;
}

export const ProjectModal: React.FC<ProjectModalProps> = ({
  open,
  editingProject,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(PROJECT_COLORS[0]);
  const [icon, setIcon] = useState('folder');
  const [workspacePath, setWorkspacePath] = useState('');
  const [systemHint, setSystemHint] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editingProject) {
      setName(editingProject.name);
      setDescription(editingProject.description || '');
      setColor(editingProject.color || PROJECT_COLORS[0]);
      setIcon(editingProject.icon || 'folder');
      setWorkspacePath(editingProject.workspacePath || '');
      setSystemHint(editingProject.systemHint || '');
    } else {
      setName('');
      setDescription('');
      setColor(PROJECT_COLORS[Math.floor(Math.random() * PROJECT_COLORS.length)]);
      setIcon('folder');
      setWorkspacePath('');
      setSystemHint('');
    }
    setError('');
  }, [open, editingProject]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('请输入项目名称');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({
        name: name.trim(),
        description: description.trim(),
        color,
        icon,
        workspacePath: workspacePath.trim(),
        systemHint: systemHint.trim(),
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          background: 'var(--ag-bg-surface)',
          borderColor: 'var(--ag-border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-6 py-4 border-b"
          style={{ borderColor: 'var(--ag-border)' }}
        >
          <div className="flex items-center gap-3">
            <ProjectIcon icon={icon} color={color} size="md" />
            <div>
              <h2 className="text-base font-semibold">
                {editingProject ? '编辑项目' : '新建项目'}
              </h2>
              <p className="text-xs" style={{ color: 'var(--ag-text-muted)' }}>
                将相关反重力会话归类至同一工作空间
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition"
            style={{ color: 'var(--ag-text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--ag-text-secondary)' }}>
              项目名称 <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：前端重构、AI 助手插件"
              className="w-full px-3.5 py-2 text-sm rounded-xl border outline-none focus:ring-2 focus:ring-blue-500/30 transition"
              style={{
                background: 'var(--ag-bg-canvas)',
                borderColor: 'var(--ag-border-strong)',
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--ag-text-secondary)' }}>
              项目简介
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="一句话描述这个项目的目标或范围（可选）"
              className="w-full px-3.5 py-2 text-sm rounded-xl border outline-none focus:ring-2 focus:ring-blue-500/30 transition"
              style={{
                background: 'var(--ag-bg-canvas)',
                borderColor: 'var(--ag-border)',
              }}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--ag-text-secondary)' }}>
                主题色
              </label>
              <div className="flex flex-wrap gap-1.5">
                {PROJECT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`w-6 h-6 rounded-full transition-transform ${
                      color === c ? 'scale-110 ring-2 ring-offset-2 ring-blue-500 dark:ring-offset-[#181b23]' : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: c }}
                    title={c}
                  />
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--ag-text-secondary)' }}>
                图标
              </label>
              <div className="grid grid-cols-6 gap-1">
                {PROJECT_ICONS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setIcon(item.id)}
                    title={item.label}
                    className={`p-1.5 rounded-lg flex items-center justify-center transition border ${
                      icon === item.id
                        ? 'border-blue-500 bg-blue-500/10'
                        : 'border-transparent hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <ProjectIcon icon={item.id} color={icon === item.id ? color : '#64748b'} size="xs" withBadge={false} />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium mb-1.5" style={{ color: 'var(--ag-text-secondary)' }}>
              <FolderOpen className="w-3.5 h-3.5" />
              绑定本地路径（可选）
            </label>
            <input
              type="text"
              value={workspacePath}
              onChange={(e) => setWorkspacePath(e.target.value)}
              placeholder="/path/to/your/project/..."
              className="w-full px-3.5 py-2 text-xs font-mono rounded-xl border outline-none focus:ring-2 focus:ring-blue-500/30 transition"
              style={{
                background: 'var(--ag-bg-canvas)',
                borderColor: 'var(--ag-border)',
              }}
            />
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium mb-1.5" style={{ color: 'var(--ag-text-secondary)' }}>
              <Sparkles className="w-3.5 h-3.5" />
              项目默认上下文提示（可选）
            </label>
            <textarea
              rows={2}
              value={systemHint}
              onChange={(e) => setSystemHint(e.target.value)}
              placeholder="在此项目下发起新会话时，自动附加的架构约束、参考路径或角色说明..."
              className="w-full px-3.5 py-2 text-xs rounded-xl border outline-none focus:ring-2 focus:ring-blue-500/30 transition resize-none"
              style={{
                background: 'var(--ag-bg-canvas)',
                borderColor: 'var(--ag-border)',
              }}
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm rounded-xl border hover:bg-black/5 dark:hover:bg-white/5 transition"
              style={{ borderColor: 'var(--ag-border)' }}
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 transition"
            >
              {saving ? '保存中...' : editingProject ? '保存修改' : '创建项目'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
