import { useEffect } from 'react';
export const BEFORE_NAVIGATE = 'tvlister:before-navigate';
export function requestNavigation() {
  return window.dispatchEvent(new window.Event(BEFORE_NAVIGATE, { cancelable: true }));
}
export function useUnsavedChanges(dirty) {
  useEffect(() => {
    if (!dirty) return;
    const unload = (event) => { event.preventDefault(); event.returnValue = ''; };
    const navigate = (event) => {
      if (!window.confirm('Hay cambios sin guardar. ¿Quieres salir de esta sección y descartarlos?')) event.preventDefault();
    };
    window.addEventListener('beforeunload', unload);
    window.addEventListener(BEFORE_NAVIGATE, navigate);
    return () => {
      window.removeEventListener('beforeunload', unload);
      window.removeEventListener(BEFORE_NAVIGATE, navigate);
    };
  }, [dirty]);
}
