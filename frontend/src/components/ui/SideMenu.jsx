import { useSearchParams } from "react-router-dom";
import Search from "./Search";
import { BROWSE_CATEGORIES } from "../../constants/categories.js";

const SORTS = [
  { value: "newest", label: "Newest" },
  { value: "popular", label: "Most Popular" },
  { value: "trending", label: "Trending" },
  { value: "oldest", label: "Oldest" },
];

const SideMenu = () => {
  const [searchParams, setSearchParams] = useSearchParams();

  const handleFilterChange = (e) => {
    if (searchParams.get("sort") !== e.target.value) {
      setSearchParams({
        ...Object.fromEntries(searchParams),
        sort: e.target.value,
      });
    }
  };
  const handleCategoryChange = (category) => {
    if (searchParams.get("cat") === category) return;
    const next = new URLSearchParams(searchParams);
    if (category) next.set("cat", category);
    else next.delete("cat");
    setSearchParams(next);
  };

  return (
    <div className="h-max sticky top-8 p-4">
      <h1 className="mb-4 text-sm font-medium">Search</h1>
      <Search />
      <h1 className="mt-8 mb-4 text-sm font-medium">Filter</h1>
      <div className="flex flex-col gap-2 text-sm">
        {SORTS.map(({ value, label }) => (
          <label key={value} className="flex item-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="sort"
              onChange={handleFilterChange}
              value={value}
              checked={searchParams.get("sort") === value}
              className="appearance-none w-4 h-4 border-[1.5px] border-blue-800 rounded-sm checked:bg-blue-800 cursor-pointer bg-white"
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <h1 className="mt-8 mb-4 text-sm font-medium">Category</h1>

      <div className="flex flex-col gap-2 text-sm">
        <span
          className="underline cursor-pointer"
          onClick={() => handleCategoryChange(null)}
        >
          All
        </span>
        {BROWSE_CATEGORIES.map(({ value, label }) => (
          <span
            key={value}
            className="underline cursor-pointer"
            onClick={() => handleCategoryChange(value)}
          >
            {label}
          </span>
        ))}
      </div>
    </div>
  );
};

export default SideMenu;
