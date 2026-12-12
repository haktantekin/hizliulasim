import SearchBar from "@/components/home/SearchBar";
import ExploreCategories from "@/components/explore/ExploreCategories";

export default function KesfetPage() {
  return (
    <div className="container mx-auto pb-4 px-4 pt-6">
      <h1 className="mb-4 text-2xl font-bold text-brand-dark-blue">Yakındaki Yerleri Keşfet</h1>
      <div className="w-full mb-4">
        <SearchBar />
      </div>
      <ExploreCategories />
    </div>
  );
}
