import { useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

const Search = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // start from the URL and follow it when it changes
  const urlSearch = searchParams.get("search") ?? "";
  const [query, setQuery] = useState(urlSearch);
  const [seenSearch, setSeenSearch] = useState(urlSearch);
  if (seenSearch !== urlSearch) {
    setSeenSearch(urlSearch);
    setQuery(urlSearch);
  }

  const handleKeyPress = (e) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    const onPosts = location.pathname === "/posts";
    const next = new URLSearchParams(onPosts ? searchParams : undefined);
    if (query) next.set("search", query);
    else next.delete("search");

    if (onPosts) setSearchParams(next);
    else navigate(`/posts?${next}`);
  };
  return (
    <div className="bg-gray-100 rounded-full p-2 flex items-center gap-2">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="gray"
      >
        <circle cx="10.5" cy="10.5" r="7.5"></circle>
        <line x1="16.5" y1="16.5" x2="22" y2="22"></line>
      </svg>
      <input
        type="text"
        placeholder="Search a post ..."
        aria-label="Search posts"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="bg-transparent outline-none"
        onKeyDown={handleKeyPress}
      />
    </div>
  );
};

export default Search;
