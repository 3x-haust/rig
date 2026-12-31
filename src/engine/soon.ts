/** Runs once before the next frame, or shortly after when the window is covered and draws no frames. */
export function soon(run: () => void) {
  let done = false
  const once = () => {
    if (done) return
    done = true
    clearTimeout(late)
    run()
  }
  const late = setTimeout(once, 50)
  requestAnimationFrame(once)
}
