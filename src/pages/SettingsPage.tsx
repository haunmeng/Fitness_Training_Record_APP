import { useState, useRef } from 'react'
import {
  Download, Upload, HelpCircle,
  Plus, Dumbbell, Play, History as HistoryIcon,
  CheckCircle, AlertCircle, Watch, RefreshCw, Palette, Check,
  Copy, Share2, ClipboardPaste, Sun, Moon, Sparkles, Pipette,
} from 'lucide-react'
import { copyTextToClipboard, useDataIO } from '../hooks/useDataIO'
import { useWatchSync } from '../hooks/useWatchSync'
import { SYNC_STATUS } from '../services/xlink-protocol'
import Modal from '../components/Modal'
import type { ExportResult, ImportMode, ImportResult } from '../hooks/useDataIO'
import { APP_THEMES, SURFACE_MODES } from '../contexts/ThemeConfig'
import { useTheme } from '../contexts/useTheme'

const GUIDE_STEPS = [
  {
    icon: Plus,
    title: '添加训练项目',
    desc: '在「项目」页面点击 + 创建自定义训练项目（如卧推、深蹲）。可以设置历史最大重量/组数和日常训练参考重量/组数。',
  },
  {
    icon: Dumbbell,
    title: '选择项目开始训练',
    desc: '进入「训练」页面，从项目列表中选择今天要练的项目。也可以保存训练计划模板一键开练，或搜索时现场新建动作。',
  },
  {
    icon: Play,
    title: '逐组记录',
    desc: '每完成一组后输入重量和次数，点击「完成」记录。点击已完成的组胶囊可随时修改或删除，休息时可使用正计时或预设倒计时。',
  },
  {
    icon: CheckCircle,
    title: '结束训练',
    desc: '所有项目训练完成后点击右上角「结束」查看训练用时与总容量小结并写备注。如果不想保留可以选择「丢弃本次训练」。',
  },
  {
    icon: HistoryIcon,
    title: '查看历史与统计',
    desc: '在「历史」页面可以查看所有训练记录、一键按原组合再练一次；点击「统计与趋势」可查看每个项目的力量进步折线图。',
  },
]

interface PendingImportSource {
  label: string
  data: File | string
}

export default function SettingsPage() {
  const { themeId, surfaceMode, customColor, setTheme, setSurfaceMode, setCustomColor } = useTheme()
  const { exportData, downloadJSON, shareBackupFile, importData } = useDataIO()
  const {
    status: syncStatus,
    statusDetail,
    lastSyncAt,
    isSyncing,
    isConnected,
    isBridgeAvailable,
    initConnection,
    pushToWatch,
    pullFromWatch,
    syncBidirectional,
    pingWatch,
    disconnect,
  } = useWatchSync()

  const [isExporting, setIsExporting] = useState(false)
  const [exportResult, setExportResult] = useState<ExportResult | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [copiedBackup, setCopiedBackup] = useState(false)

  const [importResult, setImportResult] = useState<ImportResult | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [importConfirm, setImportConfirm] = useState<PendingImportSource | null>(null)
  const [importMode, setImportMode] = useState<ImportMode>('merge')

  const [showPasteImport, setShowPasteImport] = useState(false)
  const [pastedJson, setPastedJson] = useState('')
  const [pasteError, setPasteError] = useState('')

  const [showGuide, setShowGuide] = useState(false)
  const [syncMessage, setSyncMessage] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleExport = async () => {
    if (isExporting) return
    setIsExporting(true)
    setExportError(null)
    setCopiedBackup(false)
    try {
      const result = await downloadJSON()
      setExportResult(result)
    } catch (e) {
      setExportError(e instanceof Error ? e.message : String(e))
    } finally {
      setIsExporting(false)
    }
  }

  const handleCopyJsonFallback = async (jsonOverride?: string) => {
    try {
      let text = jsonOverride
      if (!text) {
        const data = await exportData()
        text = JSON.stringify(data, null, 2)
      }
      const ok = await copyTextToClipboard(text)
      if (ok) {
        setCopiedBackup(true)
        setTimeout(() => setCopiedBackup(false), 3000)
      } else {
        setExportError('复制到剪贴板失败，请重试')
      }
    } catch (e) {
      setExportError(e instanceof Error ? e.message : String(e))
    }
  }

  const handleReshare = async () => {
    if (!exportResult?.shareUri) return
    try {
      await shareBackupFile(exportResult.shareUri)
      setExportResult(prev => (prev ? { ...prev, shared: true, shareCanceled: false, shareError: undefined } : prev))
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!msg.toLowerCase().includes('cancel')) {
        setExportResult(prev => (prev ? { ...prev, shareError: msg } : prev))
      }
    }
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      setImportMode('merge')
      setImportConfirm({ label: file.name, data: file })
    }
    e.target.value = ''
  }

  const handlePasteSubmit = () => {
    const trimmed = pastedJson.trim()
    if (!trimmed) {
      setPasteError('请先粘贴之前复制的 JSON 备份内容')
      return
    }
    try {
      const parsed = JSON.parse(trimmed.replace(/^\uFEFF/, '')) as Record<string, unknown>
      if (!Array.isArray(parsed.exercises) || !Array.isArray(parsed.workoutSessions) || !Array.isArray(parsed.workoutSets)) {
        setPasteError('文本缺少必要的训练数据字段，请确认复制完整')
        return
      }
    } catch {
      setPasteError('不是合法的 JSON 格式，请确认没有漏复制首尾括号')
      return
    }

    setPasteError('')
    setShowPasteImport(false)
    setImportMode('merge')
    setImportConfirm({ label: '粘贴的备份文本', data: trimmed })
    setPastedJson('')
  }

  const handleImportConfirm = async () => {
    if (!importConfirm) return
    setImportError(null)
    try {
      const result = await importData(importConfirm.data, importMode)
      setImportResult(result)
    } catch (e) {
      setImportError(e instanceof Error ? e.message : String(e))
    }
    setImportConfirm(null)
  }

  const handleSyncBidirectional = async () => {
    if (isSyncing) return
    setSyncMessage('正在同步...')
    if (!isConnected) {
      const connected = await initConnection('com.gemn.fitness.watch')
      if (!connected) {
        setSyncMessage(null)
        return
      }
    }
    const result = await syncBidirectional()
    if (result.success) {
      setSyncMessage('同步完成 ✓')
      setTimeout(() => setSyncMessage(null), 3000)
    } else {
      setSyncMessage('同步失败: ' + (result.error || '未知错误'))
    }
  }

  const handlePingWatch = async () => {
    if (isSyncing) return
    setSyncMessage('正在测试手表握手...')
    if (!isConnected) {
      const connected = await initConnection('com.gemn.fitness.watch')
      if (!connected) {
        setSyncMessage(null)
        return
      }
    }
    const res = await pingWatch()
    if (res.success) {
      setSyncMessage(`握手成功 ✓ (${res.rttMs ?? 0}ms)`)
      setTimeout(() => setSyncMessage(null), 3000)
    } else {
      setSyncMessage('握手失败: ' + (res.error || '未知错误'))
    }
  }

  const handlePushToWatch = async () => {
    if (isSyncing) return
    setSyncMessage('正在导出到手表...')
    const result = await pushToWatch()
    if (result.success) {
      setSyncMessage('导出成功 ✓')
      setTimeout(() => setSyncMessage(null), 3000)
    } else {
      setSyncMessage('导出失败: ' + (result.error || '未知错误'))
    }
  }

  const handlePullFromWatch = async () => {
    if (isSyncing) return
    setSyncMessage('正在从手表导入...')
    const result = await pullFromWatch()
    if (result.success && result.stats) {
      setSyncMessage(`导入完成: ${result.stats.exercises}项目 ${result.stats.sessions}记录 ${result.stats.sets}组`)
      setTimeout(() => setSyncMessage(null), 4000)
    } else {
      setSyncMessage('导入失败: ' + (result.error || '未知错误'))
    }
  }

  const formatSyncTime = (iso: string | null) => {
    if (!iso) return ''
    const d = new Date(iso)
    const now = new Date()
    const diffMin = Math.floor((now.getTime() - d.getTime()) / 60000)
    if (diffMin < 1) return '刚刚'
    if (diffMin < 60) return `${diffMin}分钟前`
    return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  }

  return (
    <div className="px-4 pt-6 pb-4 max-w-lg mx-auto">
      <h1 className="text-2xl font-bold text-text mb-6">设置</h1>

      <div className="mb-6 space-y-4">
        <div>
          <h2 className="text-sm font-medium text-text2 uppercase tracking-wider mb-3">界面外观与色彩方案</h2>
          <p className="text-xs text-text3 mb-2">底色风格</p>
          <div className="grid grid-cols-2 gap-2">
            {SURFACE_MODES.map(mode => {
              const active = surfaceMode === mode.id
              const IconComp = mode.id === 'light' ? Sun : mode.id === 'tinted' ? Sparkles : Moon
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setSurfaceMode(mode.id)}
                  className={`rounded-xl border p-2.5 text-left transition-all active:scale-[0.98] ${
                    active ? 'border-accent bg-surface2' : 'border-border bg-surface active:bg-surface2'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text">
                      <IconComp size={14} className={active ? 'text-accent' : 'text-text3'} />
                      {mode.name}
                    </span>
                    {active && <Check size={13} className="text-accent flex-shrink-0" />}
                  </div>
                  <p className="text-[11px] text-text3 mt-1">{mode.desc}</p>
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <p className="text-xs text-text3 mb-2">精选主题色（10 款）</p>
          <div className="grid grid-cols-2 gap-2">
            {APP_THEMES.map(theme => {
              const selected = theme.id === themeId
              const previewAccent = surfaceMode === 'light' ? theme.lightAccent : theme.accent
              const previewAccent2 = surfaceMode === 'light' ? theme.lightAccent2 : theme.accent2
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => setTheme(theme.id)}
                  className={`relative rounded-xl border p-2.5 text-left transition-all active:scale-[0.98] ${
                    selected ? 'border-accent bg-surface2' : 'border-border bg-surface active:bg-surface2'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-6 h-6 rounded-lg flex items-center justify-center flex-shrink-0"
                        style={{ backgroundColor: `${previewAccent}26` }}
                      >
                        <Palette size={13} style={{ color: previewAccent }} />
                      </span>
                      <span className="text-sm font-medium text-text truncate">{theme.name}</span>
                    </div>
                    {selected && (
                      <span className="w-4 h-4 rounded-full bg-accent text-on-accent flex items-center justify-center flex-shrink-0">
                        <Check size={11} />
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-2">
                    <p className="text-[11px] text-text3 truncate">{theme.description}</p>
                    <div className="flex gap-1 flex-shrink-0">
                      <span className="w-3.5 h-1.5 rounded-full" style={{ backgroundColor: previewAccent }} />
                      <span className="w-3.5 h-1.5 rounded-full" style={{ backgroundColor: previewAccent2 }} />
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        {/* Custom Color Picker */}
        <label
          className={`rounded-xl border p-3 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
            themeId === 'custom' ? 'border-accent bg-surface2' : 'border-border bg-surface active:bg-surface2'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 border border-border"
              style={{ backgroundColor: `${customColor}28` }}
            >
              <Pipette size={16} style={{ color: customColor }} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-text">自定义专属色</span>
                <span className="text-[11px] font-mono text-text3 uppercase">{customColor}</span>
              </div>
              <p className="text-xs text-text3 mt-0.5">点击右侧色块调配任意你喜欢的颜色</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <input
              type="color"
              value={customColor}
              onChange={e => setCustomColor(e.target.value)}
              className="w-9 h-9 rounded-lg border border-border bg-transparent cursor-pointer p-0.5"
              aria-label="选择自定义主题颜色"
            />
          </div>
        </label>
      </div>

      {/* Usage Guide */}
      <div className="mb-6">
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className="w-full bg-surface border border-border rounded-xl p-4 flex items-center gap-4 active:bg-surface2 transition-colors"
        >
          <div className="w-10 h-10 rounded-lg bg-accent/10 flex items-center justify-center">
            <HelpCircle size={20} className="text-accent" />
          </div>
          <div className="text-left flex-1">
            <h3 className="font-medium text-text">使用说明</h3>
            <p className="text-xs text-text3 mt-0.5">查看应用使用方法</p>
          </div>
        </button>
      </div>

      {/* Data Management */}
      <div className="mb-6">
        <h2 className="text-sm font-medium text-text2 uppercase tracking-wider mb-3">数据管理</h2>
        <div className="space-y-2">
          {/* Export */}
          <button
            type="button"
            onClick={() => void handleExport()}
            disabled={isExporting}
            className="w-full bg-surface border border-border rounded-xl p-4 flex items-center gap-4 active:bg-surface2 transition-colors disabled:opacity-60"
          >
            <div className="w-10 h-10 rounded-lg bg-accent/10 flex items-center justify-center">
              <Download size={20} className="text-accent" />
            </div>
            <div className="text-left flex-1">
              <h3 className="font-medium text-text">
                {isExporting ? '正在生成备份...' : '导出数据'}
              </h3>
              <p className="text-xs text-text3 mt-0.5">
                保存至公共目录并调起分享，支持复制文本兜底
              </p>
            </div>
          </button>

          {/* Import from File */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full bg-surface border border-border rounded-xl p-4 flex items-center gap-4 active:bg-surface2 transition-colors"
          >
            <div className="w-10 h-10 rounded-lg bg-warn/10 flex items-center justify-center">
              <Upload size={20} className="text-warn" />
            </div>
            <div className="text-left flex-1">
              <h3 className="font-medium text-text">从文件导入</h3>
              <p className="text-xs text-text3 mt-0.5">选择 JSON 备份文件，支持合并或覆盖恢复</p>
            </div>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="*/*"
            className="hidden"
            onChange={handleFileChange}
          />

          {/* Import from Pasted Text */}
          <button
            type="button"
            onClick={() => {
              setPasteError('')
              setShowPasteImport(true)
            }}
            className="w-full bg-surface border border-border rounded-xl p-3.5 flex items-center gap-4 active:bg-surface2 transition-colors"
          >
            <div className="w-10 h-10 rounded-lg bg-surface2 flex items-center justify-center">
              <ClipboardPaste size={19} className="text-text2" />
            </div>
            <div className="text-left flex-1">
              <h3 className="font-medium text-text text-sm">从粘贴文本导入</h3>
              <p className="text-xs text-text3 mt-0.5">若直接粘贴过备份文本，可在此一键恢复</p>
            </div>
          </button>
        </div>
      </div>

      {/* Watch Sync */}
      <div className="mb-6">
        <h2 className="text-sm font-medium text-text2 uppercase tracking-wider mb-3">手表同步</h2>

        <div className="bg-surface border border-border rounded-xl p-4 mb-3">
          <div className="flex items-center gap-3 mb-3">
            <div className={`w-3 h-3 rounded-full ${
              isConnected ? 'bg-green-500' :
              syncStatus === SYNC_STATUS.CONNECTING || syncStatus === SYNC_STATUS.SYNCING ? 'bg-blue-500' :
              syncStatus === SYNC_STATUS.ERROR ? 'bg-red-500' : 'bg-gray-500'
            }`} />
            <span className="text-sm text-text">
              {isConnected ? '已连接' :
               syncStatus === SYNC_STATUS.CONNECTING ? '连接中...' :
               syncStatus === SYNC_STATUS.SYNCING ? '同步中...' :
               syncStatus === SYNC_STATUS.ERROR ? '连接错误' : '未连接'}
            </span>
            {lastSyncAt && (
              <span className="text-xs text-text3 ml-auto">
                上次同步: {formatSyncTime(lastSyncAt)}
              </span>
            )}
          </div>

          {(syncMessage || statusDetail.error) && (
            <p className={`text-xs mb-3 ${
              (syncMessage && (syncMessage.includes('失败') || syncMessage.includes('错误') || syncMessage.includes('超时'))) || (!syncMessage && statusDetail.error)
                ? 'text-danger' : 'text-accent'
            }`}>
              {syncMessage || statusDetail.error}
            </p>
          )}

          {statusDetail.diagnostics && (
            <div className="bg-surface2/70 border border-border rounded-lg p-2.5 mb-3 text-[11px] text-text3 space-y-1">
              <p>
                vivo 健康: {statusDetail.diagnostics.healthInstalled ? `已安装 (v${statusDetail.diagnostics.healthDeviceVersion ?? -1})` : '未安装'}
                {' · '}配对数: {statusDetail.diagnostics.boundWatchCount ?? -1}
              </p>
              <p>
                鉴权: {statusDetail.diagnostics.permissionPass ? '通过' : '未通过'}
                {' · '}通道: {statusDetail.diagnostics.binderConnected ? '已绑定' : '未绑定'}
                {statusDetail.diagnostics.deviceInfoCode !== undefined && statusDetail.diagnostics.deviceInfoCode !== -999
                  ? ` · 设备码: ${statusDetail.diagnostics.deviceInfoCode}` : ''}
                {statusDetail.diagnostics.lastSendCode !== undefined && statusDetail.diagnostics.lastSendCode !== -999
                  ? ` · 发包码: ${statusDetail.diagnostics.lastSendCode}` : ''}
              </p>
              <p className="truncate">
                AppID: {statusDetail.diagnostics.manifestAppId ?? '-'} · 收包: {statusDetail.diagnostics.rxCount ?? 0}
                {statusDetail.diagnostics.lastRxType ? ` (${statusDetail.diagnostics.lastRxType})` : ''}
                {statusDetail.diagnostics.preferredTransport ? ` · ${statusDetail.diagnostics.preferredTransport}` : ''}
              </p>
              {statusDetail.diagnostics.deviceInfoData && (
                <p className="truncate">设备响应: {statusDetail.diagnostics.deviceInfoData}</p>
              )}
              {statusDetail.diagnostics.lastSendData && (
                <p className="truncate">发包响应: {statusDetail.diagnostics.lastSendData}</p>
              )}
            </div>
          )}

          <div className="space-y-2">
            {!isConnected ? (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleSyncBidirectional}
                  disabled={isSyncing}
                  className="w-full bg-accent text-on-accent font-semibold py-3 rounded-lg flex items-center justify-center gap-2 active:opacity-80 transition-opacity"
                >
                  <Watch size={18} />
                  <span>{isBridgeAvailable ? '连接并同步' : '连接并同步 (需 SDK)'}</span>
                </button>
                <button
                  type="button"
                  onClick={handlePingWatch}
                  disabled={isSyncing}
                  className="w-full bg-surface2 border border-border text-text2 py-2 rounded-lg text-xs font-medium active:bg-surface transition-colors"
                >
                  连接并测试握手 (Ping)
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleSyncBidirectional}
                  disabled={isSyncing}
                  className="w-full bg-accent text-on-accent font-semibold py-3 rounded-lg flex items-center justify-center gap-2 active:opacity-80 transition-opacity disabled:opacity-50"
                >
                  <RefreshCw size={18} className={isSyncing ? 'animate-spin' : ''} />
                  <span>{isSyncing ? '同步中...' : '一键同步'}</span>
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handlePushToWatch}
                    disabled={isSyncing}
                    className="flex-1 bg-surface2 border border-border text-text py-2.5 rounded-lg text-sm font-medium active:bg-surface transition-colors disabled:opacity-50"
                  >
                    ↑ 导出到手表
                  </button>
                  <button
                    type="button"
                    onClick={handlePullFromWatch}
                    disabled={isSyncing}
                    className="flex-1 bg-surface2 border border-border text-text py-2.5 rounded-lg text-sm font-medium active:bg-surface transition-colors disabled:opacity-50"
                  >
                    ↓ 从手表导入
                  </button>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handlePingWatch}
                    disabled={isSyncing}
                    className="flex-1 bg-surface2 border border-border text-text2 py-2 rounded-lg text-xs font-medium active:bg-surface transition-colors"
                  >
                    测试握手
                  </button>
                  <button
                    type="button"
                    onClick={disconnect}
                    className="flex-1 text-xs text-text3 py-2 active:text-text2 transition-colors"
                  >
                    断开连接
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {!isBridgeAvailable && (
          <div className="bg-warn/10 border border-warn/30 rounded-xl p-3">
            <p className="text-xs text-warn/90">
              ⚠️ 手表同步需集成 vivo 智能终端设备 SDK（device-rpc.aar）。
              当前使用 Mock 模式，仅用于开发测试。
            </p>
          </div>
        )}
      </div>

      {/* About */}
      <div>
        <h2 className="text-sm font-medium text-text2 uppercase tracking-wider mb-3">关于</h2>
        <div className="bg-surface border border-border rounded-xl p-4">
          <p className="text-sm text-text2">健身训练记录 v1.7.0</p>
          <p className="text-xs text-text3 mt-1">本地存储 · 无需联网 · 数据安全</p>
        </div>
      </div>

      {/* Export Result / Fallback Modal */}
      <Modal
        open={exportResult !== null || exportError !== null}
        onClose={() => { setExportResult(null); setExportError(null); setCopiedBackup(false) }}
        title={exportError ? '导出异常' : '备份已生成'}
      >
        {exportError ? (
          <div className="space-y-4">
            <div className="text-center">
              <AlertCircle size={40} className="text-danger mx-auto mb-2" />
              <p className="text-sm text-text2">{exportError}</p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyJsonFallback()}
              className="w-full bg-accent text-on-accent font-semibold py-3 rounded-lg flex items-center justify-center gap-2"
            >
              <Copy size={16} />
              {copiedBackup ? '已复制到剪贴板 ✓' : '改用复制备份文本 (JSON)'}
            </button>
          </div>
        ) : exportResult && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl bg-surface2 border border-border p-3">
              <CheckCircle size={26} className="text-accent flex-shrink-0" />
              <div className="text-xs text-text2 space-y-0.5 min-w-0">
                <p className="font-medium text-text">
                  已备份 {exportResult.counts.exercises} 个项目 · {exportResult.counts.sessions} 次训练 · {exportResult.counts.sets} 组
                </p>
                <p className="text-text3 truncate">文件名：{exportResult.filename}</p>
              </div>
            </div>

            {exportResult.isNative && (
              <div className="rounded-xl bg-surface2/70 border border-border p-3 text-xs space-y-1.5">
                {exportResult.documentsSaved ? (
                  <p className="text-accent">
                    ✓ 已自动保存至公共目录：<span className="font-mono break-all">{exportResult.documentsPath}</span>
                    <span className="block text-text3 mt-0.5">（手机文件管理可见，卸载应用也不会丢失）</span>
                  </p>
                ) : (
                  <p className="text-warn">
                    ! 未能写入公共 Documents 目录，建议通过下方分享或复制保存备份。
                  </p>
                )}

                {exportResult.shared && (
                  <p className="text-accent">✓ 系统分享已发送</p>
                )}
                {exportResult.shareCanceled && (
                  <p className="text-text3">系统分享已取消，可重新点击分享或直接复制文本。</p>
                )}
                {exportResult.shareError && (
                  <p className="text-danger">系统分享调起失败：{exportResult.shareError}</p>
                )}
              </div>
            )}

            <div className="space-y-2">
              {exportResult.isNative && exportResult.shareUri && (
                <button
                  type="button"
                  onClick={() => void handleReshare()}
                  className="w-full bg-accent text-on-accent font-semibold py-3 rounded-lg flex items-center justify-center gap-2 active:scale-[0.99]"
                >
                  <Share2 size={16} />
                  {exportResult.shared ? '再次分享备份文件' : '分享备份文件到微信 / 网盘'}
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleCopyJsonFallback(exportResult.json)}
                className={`w-full py-3 rounded-lg font-medium flex items-center justify-center gap-2 border transition-colors ${
                  copiedBackup
                    ? 'bg-accent/15 border-accent text-accent'
                    : 'bg-surface2 border-border text-text'
                }`}
              >
                <Copy size={16} />
                {copiedBackup ? '完整备份已复制到剪贴板 ✓' : '复制完整备份文本 (JSON)'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Paste JSON Import Modal */}
      <Modal
        open={showPasteImport}
        onClose={() => setShowPasteImport(false)}
        title="从文本粘贴恢复"
      >
        <div className="space-y-3">
          <p className="text-xs text-text3">
            将之前通过「复制备份文本」保存在微信收藏或备忘录里的 JSON 内容完整粘贴到下方：
          </p>
          <textarea
            rows={6}
            value={pastedJson}
            onChange={e => {
              setPastedJson(e.target.value)
              setPasteError('')
            }}
            placeholder='{"version": 3, "exercises": [...], ...}'
            className="w-full bg-surface2 border border-border rounded-xl p-3 text-xs font-mono text-text placeholder-text3 focus:outline-none focus:border-accent"
          />
          {pasteError && <p className="text-xs text-danger">{pasteError}</p>}
          <button
            type="button"
            onClick={handlePasteSubmit}
            className="w-full bg-accent text-on-accent font-semibold py-3 rounded-lg"
          >
            下一步：选择导入方式
          </button>
        </div>
      </Modal>

      {/* Import Result Modal */}
      <Modal
        open={importResult !== null || importError !== null}
        onClose={() => { setImportResult(null); setImportError(null) }}
        title={importError ? '导入失败' : '导入成功'}
      >
        <div className="space-y-4 text-center">
          {importResult && (
            <>
              <CheckCircle size={40} className="text-accent mx-auto" />
              <div className="text-sm text-text2">
                <p>新增项目: {importResult.exercises} 个</p>
                <p>导入记录: {importResult.sessions} 次</p>
                <p>导入组数: {importResult.sets} 组</p>
              </div>
            </>
          )}
          {importError && (
            <>
              <AlertCircle size={40} className="text-danger mx-auto" />
              <p className="text-sm text-text2">{importError}</p>
            </>
          )}
          <button
            type="button"
            onClick={() => { setImportResult(null); setImportError(null) }}
            className="w-full bg-accent text-on-accent font-semibold py-3 rounded-lg"
          >
            确定
          </button>
        </div>
      </Modal>

      {/* Import Confirmation Modal */}
      <Modal
        open={importConfirm !== null}
        onClose={() => setImportConfirm(null)}
        title="选择导入方式"
      >
        <div className="space-y-4">
          <p className="text-text3 text-xs truncate">
            备份来源: {importConfirm?.label}
          </p>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setImportMode('merge')}
              className={`w-full rounded-xl border p-3 text-left transition-colors ${
                importMode === 'merge'
                  ? 'border-accent bg-accent/10'
                  : 'border-border bg-surface2'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-text">合并导入（推荐）</span>
                {importMode === 'merge' && <Check size={16} className="text-accent" />}
              </div>
              <p className="text-xs text-text3 mt-1">
                保留当前手机数据，按名称智能合并训练项目并去重追加新记录。
              </p>
            </button>

            <button
              type="button"
              onClick={() => setImportMode('overwrite')}
              className={`w-full rounded-xl border p-3 text-left transition-colors ${
                importMode === 'overwrite'
                  ? 'border-danger bg-danger/10'
                  : 'border-border bg-surface2'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-danger">覆盖导入</span>
                {importMode === 'overwrite' && <Check size={16} className="text-danger" />}
              </div>
              <p className="text-xs text-text3 mt-1">
                清空当前所有本地数据，完全替换为该备份文件中的内容（不可撤销）。
              </p>
            </button>
          </div>

          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setImportConfirm(null)}
              className="flex-1 bg-surface2 text-text border border-border py-3 rounded-lg font-medium"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void handleImportConfirm()}
              className={`flex-1 py-3 rounded-lg font-semibold ${
                importMode === 'overwrite'
                  ? 'bg-danger text-white'
                  : 'bg-accent text-on-accent'
              }`}
            >
              {importMode === 'overwrite' ? '确认覆盖' : '开始合并'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Usage Guide Modal */}
      <Modal open={showGuide} onClose={() => setShowGuide(false)} title="使用说明">
        <div className="space-y-4">
          {GUIDE_STEPS.map((step, i) => (
            <div key={i} className="flex gap-3">
              <div className="flex-shrink-0 w-8 h-8 rounded-full bg-accent/10 flex items-center justify-center mt-0.5">
                <step.icon size={16} className="text-accent" />
              </div>
              <div>
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-xs text-accent font-medium">步骤 {i + 1}</span>
                  <h4 className="text-sm font-medium text-text">{step.title}</h4>
                </div>
                <p className="text-xs text-text3 leading-relaxed">{step.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  )
}
