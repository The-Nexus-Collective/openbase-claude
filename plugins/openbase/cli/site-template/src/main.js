// Plain, framework-free behaviour for the starter. Replace it freely, or
// delete it and build the site with any framework you like.

// The current year in the footer.
var year = document.getElementById('year')
if (year) year.textContent = String(new Date().getFullYear())

// A minimal contact form that posts JSON to the OpenWebsite endpoint and
// shows the result in place, without leaving the page.
var form = document.getElementById('contact-form')
if (form) {
  form.addEventListener('submit', function (ev) {
    ev.preventDefault()
    var note = form.querySelector('.form-note')
    var data = { name: form.name.value, email: form.email.value, message: form.message.value }
    fetch(form.action, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) {
        if (note) {
          note.hidden = false
          note.textContent = r.ok ? 'Thanks — your message is on its way.' : 'Sorry, that did not go through. Please try again.'
        }
        if (r.ok) form.reset()
      })
      .catch(function () {
        if (note) {
          note.hidden = false
          note.textContent = 'Sorry, that did not go through. Please try again.'
        }
      })
  })
}

// Consent, drawn by the site itself. openbaseConsent is provided by
// /__openbase/consent.js. It reports the categories the approved snippets
// need; if there are none, nothing is shown.
if (window.openbaseConsent) {
  window.openbaseConsent.get().then(function (state) {
    var privacy = document.getElementById('privacy-choices')
    if (privacy) {
      privacy.hidden = false
      privacy.addEventListener('click', function () { showBanner(state) })
    }
    // Ask once, when snippets need a category the visitor has not answered yet.
    if (state && state.categories && state.categories.length && state.granted === null) showBanner(state)
  }).catch(function () {
    // Consent is kept on the site's own domain; elsewhere there is nothing to ask.
  })
}

function showBanner(state) {
  if (document.getElementById('consent-banner')) return
  var bar = document.createElement('div')
  bar.id = 'consent-banner'
  bar.className = 'consent'
  bar.innerHTML =
    '<p>This site uses optional services (' +
    state.categories.join(', ') +
    '). Allow them?</p>'
  var allow = document.createElement('button')
  allow.textContent = 'Allow'
  allow.onclick = function () { window.openbaseConsent.set(state.categories).then(function () { bar.remove() }) }
  var deny = document.createElement('button')
  deny.textContent = 'Only necessary'
  deny.onclick = function () { window.openbaseConsent.set([]).then(function () { bar.remove() }) }
  bar.appendChild(allow)
  bar.appendChild(deny)
  document.body.appendChild(bar)
}
