export const CATEGORIES = [
  { value: "general", label: "General" },
  { value: "web-design", label: "Web Design" },
  { value: "development", label: "Development" },
  { value: "databases", label: "Databases" },
  { value: "seo", label: "Search Engines" },
  { value: "marketing", label: "Marketing" },
];

// categories offered as filters in navigation ("All" covers general)
export const BROWSE_CATEGORIES = CATEGORIES.filter((c) => c.value !== "general");
