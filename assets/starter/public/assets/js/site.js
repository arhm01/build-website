/* site.js — navigation and forms. Animation is in motion.js. No dependencies. */
(function () {
  'use strict';

  /* ---------- Mobile menu ---------- */
  var toggle = document.querySelector('.nav-toggle');
  if (toggle) {
    var setOpen = function (open) {
      document.body.classList.toggle('nav-open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    };
    toggle.addEventListener('click', function () { setOpen(!document.body.classList.contains('nav-open')); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && document.body.classList.contains('nav-open')) { setOpen(false); toggle.focus(); }
    });
    document.querySelectorAll('.mobile-nav a').forEach(function (a) { a.addEventListener('click', function () { setOpen(false); }); });
    window.addEventListener('resize', function () { if (window.innerWidth > 920) setOpen(false); });
  }

  /* ---------- Forms ----------
     <form data-lead-form data-endpoint="https://…">  posts the fields as FormData to a form
     service (Formspree, Basin, Netlify Forms, a Zapier or Make webhook, a CRM). With no
     data-endpoint it only validates and shows the thank-you message, so the page can be
     reviewed before a backend exists.
     ?field=value in the page address pre-fills the field with that name. */
  var params = new URLSearchParams(window.location.search);
  params.forEach(function (value, name) {
    var field = document.querySelector('form[data-lead-form] [name="' + name.replace(/[^\w-]/g, '') + '"]');
    if (!field) return;
    if (field.tagName !== 'SELECT' || Array.prototype.some.call(field.options, function (o) { return o.value === value; })) field.value = value;
  });
  document.querySelectorAll('form[data-lead-form]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!form.reportValidity()) return;
      var endpoint = form.getAttribute('data-endpoint');
      var btn = form.querySelector('button[type="submit"]');
      var label = btn ? btn.textContent : '';
      var done = function () {
        form.classList.add('is-sent');
        var msg = form.querySelector('.form-success');
        if (msg) { msg.setAttribute('tabindex', '-1'); msg.focus(); }
      };
      if (!endpoint) { done(); return; }
      if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
      fetch(endpoint, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } })
        .then(function (res) { if (!res.ok) throw new Error(res.status); done(); })
        .catch(function () {
          if (btn) { btn.disabled = false; btn.textContent = label; }
          var err = form.querySelector('.form-error');
          if (err) { err.hidden = false; err.focus(); }
        });
    });
  });
})();
