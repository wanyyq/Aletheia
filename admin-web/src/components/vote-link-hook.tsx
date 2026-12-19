import * as React from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/components/toast"
import {
  copyText,
  getStoredVoteBase,
  normalizeVoteBase,
  saveStoredVoteBase,
} from "@/lib/format"

export function useVoteLink(serverBase: string) {
  const { toast } = useToast()
  const [open, setOpen] = React.useState(false)
  const [target, setTarget] = React.useState<string | null>(null)
  const [value, setValue] = React.useState("")
  const [error, setError] = React.useState("")

  const copyWith = React.useCallback(
    async (base: string, publicId: string) => {
      const url = `${base.replace(/\/+$/, "")}/?id=${encodeURIComponent(publicId)}`
      const ok = await copyText(url)
      if (ok) toast("投票链接已复制", "success")
      else toast("复制失败，请手动复制链接", "error")
      return ok
    },
    [toast]
  )

  const copyVoteLink = React.useCallback(
    async (publicId: string) => {
      const configured = serverBase.trim().replace(/\/+$/, "")
      const base = configured || getStoredVoteBase()
      if (base) {
        await copyWith(base, publicId)
        return
      }
      setTarget(publicId)
      setValue("")
      setError("")
      setOpen(true)
    },
    [serverBase, copyWith]
  )

  const saveAndCopy = async () => {
    const normalized = normalizeVoteBase(value)
    if (!normalized) {
      setError("请输入有效的投票端地址（https://...，本地可用 http://localhost）")
      return
    }
    saveStoredVoteBase(normalized)
    const publicId = target
    setOpen(false)
    setTarget(null)
    if (publicId) await copyWith(normalized, publicId)
  }

  const voteLinkDialog = (
    <Dialog
      isOpen={open}
      onOpenChange={(next) => {
        if (!next) {
          setOpen(false)
          setTarget(null)
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>设置投票端地址</DialogTitle>
        <DialogDescription>
          服务器未配置 PUBLIC_VOTE_BASE_URL，暂时无法生成完整投票链接。可在这里输入投票前端地址（仅保存在当前浏览器）；建议同时在 Server/.env 配置 PUBLIC_VOTE_BASE_URL 并重启服务。
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="vote-base-url">投票端地址</Label>
        <Input
          id="vote-base-url"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="https://your-vote-site.vercel.app"
        />
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </div>
      <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
        <Button
          variant="outline"
          size="sm"
          onPress={() => {
            setOpen(false)
            setTarget(null)
          }}
        >
          取消
        </Button>
        <Button size="sm" onPress={() => void saveAndCopy()}>
          保存并复制
        </Button>
      </div>
    </Dialog>
  )

  return { copyVoteLink, voteLinkDialog }
}
