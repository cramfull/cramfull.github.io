// 글 제목 아래에 "Markdown 복사" 버튼을 넣는다.
// 누르면 GitHub 저장소의 .md 원문을 가져와, 설정 부분(frontmatter)을 빼고 복사한다.
(() => {
  const RAW = "https://raw.githubusercontent.com/cramfull/cramfull.github.io/main/content/"
  const LABEL = "Markdown 복사"
  let index

  const loadIndex = () =>
    (index ??= fetch("/static/contentIndex.json")
      .then((r) => r.json())
      .then((d) => d.content ?? d))

  async function loadMarkdown(filePath, title) {
    const res = await fetch(RAW + filePath.split("/").map(encodeURIComponent).join("/"))
    if (!res.ok) throw new Error("HTTP " + res.status)
    const body = (await res.text()).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").replace(/^\s+/, "")
    return body.startsWith("# ") ? body : `# ${title}\n\n${body}`
  }

  async function copy(text) {
    // Safari는 클릭 직후에만 복사를 허용하므로, 내용을 기다리는 Promise를 바로 넘긴다
    if (window.ClipboardItem && navigator.clipboard.write) {
      const blob = text.then((t) => new Blob([t], { type: "text/plain" }))
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })])
    } else {
      await navigator.clipboard.writeText(await text)
    }
  }

  async function addButton() {
    const slug = document.body.dataset.slug
    if (!slug || slug.endsWith("index")) return
    const page = (await loadIndex())[slug]
    const meta = document.querySelector(".page-header .content-meta")
    if (!page?.filePath?.endsWith(".md") || !meta || document.body.dataset.slug !== slug) return
    if (document.querySelector(".copy-markdown")) return

    const button = document.createElement("button")
    button.type = "button"
    button.className = "copy-markdown"
    button.textContent = LABEL
    button.addEventListener("click", async () => {
      try {
        await copy(loadMarkdown(page.filePath, page.title))
        button.textContent = "복사됨 ✓"
      } catch (e) {
        console.error("[copy-markdown]", e)
        button.textContent = "복사 실패"
      }
      setTimeout(() => (button.textContent = LABEL), 2000)
    })
    meta.after(button)
  }

  document.addEventListener("nav", addButton)
  addButton()
})()
