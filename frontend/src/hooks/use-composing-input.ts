import { useCallback, useRef, useState } from "react";

export function useComposingInput(externalValue: string, onCommit: (v: string) => void) {
  const [local, setLocal] = useState(externalValue);
  const composingRef = useRef(false);
  const prevExternalRef = useRef(externalValue);

  if (prevExternalRef.current !== externalValue) {
    prevExternalRef.current = externalValue;
    if (!composingRef.current) {
      setLocal(externalValue);
    }
  }

  return {
    value: local,
    onInput: useCallback(
      (e: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const v = e.currentTarget.value;
        prevExternalRef.current = v;
        setLocal(v);
        if (!composingRef.current) {
          onCommit(v);
        }
      },
      [onCommit],
    ),
    onCompositionStart: useCallback(() => {
      composingRef.current = true;
    }, []),
    onCompositionEnd: useCallback(
      (e: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        composingRef.current = false;
        const v = e.currentTarget.value;
        prevExternalRef.current = v;
        setLocal(v);
        onCommit(v);
      },
      [onCommit],
    ),
    onBlur: useCallback(
      (e: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        if (composingRef.current) {
          composingRef.current = false;
          const v = e.currentTarget.value;
          prevExternalRef.current = v;
          setLocal(v);
          onCommit(v);
        }
      },
      [onCommit],
    ),
  };
}
