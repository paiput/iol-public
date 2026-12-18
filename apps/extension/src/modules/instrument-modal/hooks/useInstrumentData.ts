import { useCallback, useEffect, useState } from "react";
import type { ExtensionResult } from "~/shared/messaging";

type InstrumentDataState<Data> =
  | { readonly status: "loading" }
  | { readonly status: "loaded"; readonly data: Data }
  | { readonly status: "not_found" }
  | { readonly status: "unavailable" };

export function useInstrumentData<Data>(
  symbol: string,
  request: (symbol: string, onPreview: (data: Data) => void) => Promise<ExtensionResult<Data>>,
): {
  state: InstrumentDataState<Data>;
  retry: () => void;
} {
  const [state, setState] = useState<InstrumentDataState<Data>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isCurrentRequest = true;
    setState({ status: "loading" });

    const showPreview = (data: Data) => {
      if (isCurrentRequest) setState({ status: "loaded", data });
    };
    void request(symbol, showPreview).then((result) => {
      if (!isCurrentRequest) return;
      setState(result.ok ? { status: "loaded", data: result.data } : { status: result.reason });
    });

    return () => {
      isCurrentRequest = false;
    };
  }, [symbol, request, attempt]);

  const retry = useCallback(() => setAttempt((previousAttempt) => previousAttempt + 1), []);

  return { state, retry };
}
