import { translate } from '../i18n'

export async function saveTextFile(name: string, contents: string) {
  if ('__TAURI_INTERNALS__' in window) {
    const [{ save }, { writeTextFile }, { documentDir }] = await Promise.all([
      import('@tauri-apps/plugin-dialog'),
      import('@tauri-apps/plugin-fs'),
      import('@tauri-apps/api/path'),
    ])
    const documents = await documentDir()
    const separator = documents.includes('\\') ? '\\' : '/'
    const path = await save({
      title: translate('保存行程计划'),
      defaultPath: `${documents.replace(/[\\/]+$/, '')}${separator}${name}`,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    })
    if (!path) return false
    const documentsRoot = documents.replace(/[\\/]+$/, '').replace(/\\/g, '/')
    const selectedPath = path.replace(/\\/g, '/')
    if (!selectedPath.startsWith(`${documentsRoot}/`)) {
      throw new Error(translate('出于文件访问权限限制，请将计划保存在“文档”目录内。'))
    }
    await writeTextFile(path, contents)
    return true
  }

  const url = URL.createObjectURL(new Blob([contents], { type: 'text/markdown;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
  return true
}
