/**
 * Gerenciador central e exclusivo de modais e overlays (P1).
 * Garante que apenas um modal ou menu dropdown fique ativo por vez,
 * limpando backdrops, z-index e bloqueio de scroll do body ao fechar ou trocar de aba.
 */

let activeModalId = null;

export function closeMoreMenu() {
  const moreMenu = document.getElementById('header-more-menu');
  const moreBtn = document.getElementById('btn-header-more');
  if (moreMenu) moreMenu.classList.add('hidden');
  if (moreBtn) moreBtn.setAttribute('aria-expanded', 'false');
}

export function syncBodyScrollLock() {
  const openModals = document.querySelectorAll('.modal-backdrop:not(.hidden)');
  const hasOpen = openModals.length > 0;
  document.body.classList.toggle('has-open-modal', hasOpen);
  document.body.style.overflow = hasOpen ? 'hidden' : '';
  if (!hasOpen) {
    activeModalId = null;
  }
}

export function closeAllModals({ exceptId = null } = {}) {
  document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((el) => {
    if (exceptId && el.id === exceptId) return;
    el.classList.add('hidden');
    el.style.zIndex = '';
  });
  if (!exceptId) activeModalId = null;
  syncBodyScrollLock();
}

export function closeAllOverlays() {
  closeMoreMenu();
  closeAllModals();
}

export function openExclusiveModal(id) {
  const target = typeof id === 'string' ? document.getElementById(id) : id;
  if (!target) return false;

  // Fecha menu "Mais" e qualquer outro modal aberto para evitar sobreposição
  closeMoreMenu();
  closeAllModals({ exceptId: target.id });

  target.classList.remove('hidden');
  target.style.zIndex = '1100';
  activeModalId = target.id || null;
  syncBodyScrollLock();
  return true;
}

export function closeExclusiveModal(id) {
  const target = typeof id === 'string' ? document.getElementById(id) : id;
  if (target) {
    target.classList.add('hidden');
    target.style.zIndex = '';
    if (activeModalId === target.id) activeModalId = null;
  }
  syncBodyScrollLock();
}

export function toggleMoreMenu() {
  const moreMenu = document.getElementById('header-more-menu');
  const moreBtn = document.getElementById('btn-header-more');
  if (!moreMenu || !moreBtn) return false;

  const willOpen = moreMenu.classList.contains('hidden');
  if (willOpen) {
    // Evita sobreposição do menu "Mais" com qualquer modal aberto
    closeAllModals();
    moreMenu.classList.remove('hidden');
    moreBtn.setAttribute('aria-expanded', 'true');
  } else {
    closeMoreMenu();
  }
  return willOpen;
}

export function getActiveModalId() {
  return activeModalId;
}
