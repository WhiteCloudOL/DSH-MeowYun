const editor = document.querySelector('#document')
const save = document.querySelector('#save')
const reload = document.querySelector('#reload')
const status = document.querySelector('#status')
const url = './document'
let revision
let original
let busy = false

async function run(action) {
  busy = true
  editor.disabled = save.disabled = reload.disabled = true
  try {
    await action()
  } catch (error) {
    status.textContent = error.message
  } finally {
    busy = false
    reload.disabled = false
    editor.disabled = save.disabled = !revision
  }
}

function load() {
  return run(async () => {
    const response = await fetch(url)
    if (!response.ok) throw new Error('无法读取配置，请检查 DSH 登录状态后重试。')
    editor.value = original = await response.text()
    revision = response.headers.get('etag')
    status.textContent = '配置已读取。'
  })
}

reload.addEventListener('click', () => {
  if (editor.value === original || window.confirm('舍弃未保存的修改？')) void load()
})
save.addEventListener('click', () => {
  void run(async () => {
    const response = await fetch('./save', {
      method: 'PUT',
      headers: { 'content-type': 'text/plain; charset=utf-8', 'if-match': revision },
      body: editor.value,
    })
    if (!response.ok) {
      throw new Error(response.status === 401 ? '登录已失效，请重新打开 DSH。' : await response.text())
    }
    original = editor.value
    revision = response.headers.get('etag')
    status.textContent = '已保存并应用配置。'
  })
})
window.addEventListener('beforeunload', (event) => {
  if (busy || (revision && editor.value !== original)) event.preventDefault()
})
void load()
