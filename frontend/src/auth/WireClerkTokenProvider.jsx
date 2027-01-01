import { useLayoutEffect } from "react";
import { useAuth } from "@clerk/clerk-react";
import { setAuthTokenProvider } from "./tokenProvider.js";

function WireClerkTokenProvider({ children }) {
  const { getToken, isSignedIn } = useAuth();
  // layout effect: the provider must exist before children's effects fetch
  useLayoutEffect(() => {
    setAuthTokenProvider(async (opt = {}) => {
      const t = await getToken({ skipCache: !!opt.skipCache });
      return t || null;
    });
  }, [getToken, isSignedIn]);

  return children;
}

export default WireClerkTokenProvider;
