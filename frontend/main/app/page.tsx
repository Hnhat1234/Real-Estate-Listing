"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { ListingCard } from "@/components/ListingCard";
import { ListingSkeletonGrid } from "@/components/ListingSkeletonGrid";
import { NearbyFilter, type NearbyLocation } from "@/components/NearbyFilter";
import { ApiError, apiRequest } from "@/lib/api";
import { formatPrice } from "@/lib/format";
import type { ListingSummary, Page } from "@/lib/types";
import {
  alertErrorClass,
  buttonGhost,
  buttonGhostSmall,
  buttonPrimary,
  hintClass,
  inputClass,
  labelClass,
} from "@/lib/ui";

const PAGE_SIZE = 10;

const wrapClass =
  "mx-auto w-full max-w-[1440px] px-5 sm:px-9 lg:px-[clamp(22px,5vw,76px)]";
const eyebrowClass =
  "mb-[22px] text-[15px] leading-[1.3] tracking-[0.005em] text-ink-soft";
const heading2Class =
  "font-medium text-ink text-[42px] leading-[1.06] tracking-[-0.05em] sm:text-[clamp(38px,4.2vw,66px)] sm:leading-[1.04]";
const textActionClass =
  "inline-flex min-h-[42px] items-center gap-4 text-[17px] font-medium leading-[1.3] text-ink transition-colors hover:text-accent";
const outlineButtonClass =
  "inline-flex min-h-[46px] items-center justify-center gap-4 rounded-[12px] border border-line-strong px-4 py-2.5 text-base font-medium text-ink transition-colors hover:border-accent hover:bg-surface";
const darkButtonClass =
  "inline-flex min-h-[58px] items-center justify-center gap-6 rounded-[14px] bg-ink px-6 py-4 text-[17px] font-medium leading-tight text-accent-contrast transition-colors hover:bg-ink/85";

const HOW_IT_WORKS = [
  {
    audience: "For agents",
    steps: [
      {
        title: "Create your account.",
        text: "Register for an account. An administrator assigns the agent role so you can start listing.",
      },
      {
        title: "Add the property.",
        text: "Enter the details, set the location on the map and upload photos. Photos are automatically labeled and moderated.",
      },
      {
        title: "Publish and manage.",
        text: "Publish from your dashboard when the listing is complete, then update or archive it whenever you need.",
      },
    ],
  },
  {
    audience: "For buyers & renters",
    steps: [
      {
        title: "Search the listings.",
        text: "Search by title, address or city, or filter by property type, currency, price range and area.",
      },
      {
        title: "Take a closer look.",
        text: "Open a listing for photos, detected labels, price and its location on the map.",
      },
      {
        title: "Contact the agent.",
        text: "Every listing belongs to its agent — reach them directly from the listing page.",
      },
    ],
  },
];

const FAQ_ITEMS = [
  {
    question: "Do I need an account to browse listings?",
    answer:
      "No. Published listings are visible to everyone. An account is only needed for managing your profile and listings.",
  },
  {
    question: "How do I narrow down the listings?",
    answer:
      "Use the search box for a title, address, or city, and open Filters to narrow by property type, currency, price range, and area.",
  },
  {
    question: "How do I contact the agent?",
    answer:
      "The listing page shows the agent's email address when an agent is assigned to the listing.",
  },
  {
    question: "What happens to photos I upload?",
    answer:
      "Uploaded photos are automatically labeled and moderated before they appear publicly. Rejected photos show the reason so you can replace them.",
  },
];

interface Filters {
  propertyType: string;
  currency: string;
  minPrice: string;
  maxPrice: string;
  minArea: string;
  maxArea: string;
}

const EMPTY_FILTERS: Filters = {
  propertyType: "",
  currency: "",
  minPrice: "",
  maxPrice: "",
  minArea: "",
  maxArea: "",
};

interface ListingsResult {
  key: string;
  data: ListingSummary[];
  nextCursor: string | null;
  error: string | null;
}

export default function Home() {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<Filters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [filterError, setFilterError] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [pageCursors, setPageCursors] = useState<(string | null)[]>([null]);
  const [result, setResult] = useState<ListingsResult | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [featured, setFeatured] = useState<ListingSummary | null>(null);
  const [nearby, setNearby] = useState<NearbyLocation | null>(null);

  const cursor = pageCursors[page - 1] ?? null;
  const params = new URLSearchParams();
  params.set("limit", String(PAGE_SIZE));
  if (cursor) params.set("cursor", cursor);
  if (search) params.set("q", search);
  if (filters.propertyType) params.set("propertyType", filters.propertyType);
  if (filters.currency) params.set("currency", filters.currency);
  if (filters.minPrice.trim()) params.set("minPrice", filters.minPrice.trim());
  if (filters.maxPrice.trim()) params.set("maxPrice", filters.maxPrice.trim());
  if (filters.minArea.trim()) params.set("minArea", filters.minArea.trim());
  if (filters.maxArea.trim()) params.set("maxArea", filters.maxArea.trim());
  if (nearby) {
    params.set("lat", String(nearby.lat));
    params.set("lng", String(nearby.lng));
    params.set("radiusKm", String(nearby.radiusKm));
    params.set("sort", "distance");
  }
  const requestKey = params.toString();

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
      setPageCursors([null]);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    apiRequest<Page<ListingSummary>>(`/listings?${requestKey}`, { auth: false })
      .then((response) => {
        if (cancelled) return;
        setFeatured((current) => current ?? response.data[0] ?? null);
        setResult({
          key: requestKey,
          data: response.data,
          nextCursor: response.nextCursor,
          error: null,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setResult({
          key: requestKey,
          data: [],
          nextCursor: null,
          error: err instanceof ApiError ? err.message : "Unable to load listings.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [requestKey, reloadVersion]);

  const currentResult = result?.key === requestKey ? result : null;
  const loading = currentResult === null;
  const listings = currentResult?.data ?? null;
  const nextCursor = currentResult?.nextCursor ?? null;
  const error = currentResult?.error ?? null;

  const hasActiveFilters =
    Object.values(filters).some((value) => value.trim() !== "") || nearby !== null;
  const hasSearch = search.trim() !== "";

  function updateDraft<K extends keyof Filters>(field: K, value: string) {
    setDraftFilters((current) => ({ ...current, [field]: value }));
    setFilterError(null);
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hasPriceFilter = Boolean(
      draftFilters.minPrice.trim() || draftFilters.maxPrice.trim(),
    );
    if (hasPriceFilter && !draftFilters.currency) {
      setFilterError("Select a currency to filter by price.");
      return;
    }
    setFilterError(null);
    setFilters(draftFilters);
    setPage(1);
    setPageCursors([null]);
  }

  function clearFilters() {
    setDraftFilters(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setNearby(null);
    setFilterError(null);
    setPage(1);
    setPageCursors([null]);
  }

  function updateNearby(next: NearbyLocation | null) {
    setNearby(next);
    setPage(1);
    setPageCursors([null]);
  }

  function clearSearch() {
    setSearchInput("");
    setSearch("");
    setPage(1);
    setPageCursors([null]);
  }

  function retry() {
    setResult(null);
    setReloadVersion((current) => current + 1);
  }

  function goToNextPage() {
    if (!nextCursor) return;
    setPageCursors((current) => {
      const next = [...current];
      next[page] = nextCursor;
      return next;
    });
    setPage((current) => current + 1);
  }

  const featuredLocation = featured
    ? `${featured.address.city}${
        featured.address.state ? `, ${featured.address.state}` : ""
      } · ${formatPrice(featured.priceAmount, featured.currency)}`
    : "Browse the latest homes below";
  const featuredHref = featured ? `/listings/view?id=${featured.id}` : "#homes";

  return (
    <div>
      <section
        id="top"
        aria-labelledby="hero-title"
        className={`${wrapClass} scroll-mt-24 pb-10 pt-5 lg:pb-0 lg:pt-9`}
      >
        <div className="mb-7 grid items-end gap-6 lg:mb-[38px] lg:grid-cols-[1fr_290px] lg:gap-10">
          <div>
            <p className={eyebrowClass}>
              <span
                aria-hidden="true"
                className="relative top-0.5 mr-2 inline-block h-3 w-3 rotate-45 border-l-2 border-t-2 border-accent"
              />
              A good place to begin
            </p>
            <h1
              id="hero-title"
              className="font-medium text-ink text-[clamp(46px,11.5vw,72px)] leading-[1.01] tracking-[-0.06em] md:text-[clamp(64px,10vw,88px)] lg:text-[clamp(60px,7.2vw,112px)] lg:leading-[0.98] lg:tracking-[-0.062em]"
            >
              Good places.
              <br />
              Better beginnings.
            </h1>
          </div>
          <div className="pb-1 lg:pb-[5px]">
            <p className="mb-[18px] text-[17px] leading-[1.5] text-ink-soft sm:text-[18px] lg:text-xl">
              A little more light. A favorite street. Room for whatever comes next.
            </p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <a href="#homes" className={`${textActionClass} text-accent`}>
                Find your kind of home
                <Icon name="arrow" />
              </a>
              <Link href="/dashboard/listings/new" className={outlineButtonClass}>
                List a property
              </Link>
            </div>
          </div>
        </div>

        <div className="relative h-[415px] overflow-hidden rounded-[18px] bg-[#d0d7dc] sm:h-[450px] lg:h-[clamp(430px,43vw,670px)] lg:rounded-[24px]">
          <img
            src="/nookwell/hero.webp"
            width={1800}
            height={1194}
            alt="A modern home with an open courtyard, garden and floor-to-ceiling windows"
            fetchPriority="high"
            className="h-full w-full object-cover object-[53%_center] lg:object-[center_57%]"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 top-[65%] bg-linear-to-b from-transparent to-[#17212540]" />
          <div className="absolute bottom-3 left-3 z-10 flex w-[calc(100%-26px)] max-w-[calc(100%-26px)] items-center justify-between gap-3.5 rounded-[13px] bg-surface p-4 shadow-[0_8px_32px_rgba(36,35,59,0.06)] sm:bottom-6 sm:left-6 sm:w-auto sm:max-w-[calc(100%-48px)] sm:justify-start sm:gap-10 sm:rounded-[18px] sm:p-[21px]">
            <div>
              <span className="mb-1.5 block text-xs text-ink-soft sm:text-[13px]">
                {featured ? "Featured listing" : "Fresh listings"}
              </span>
              <h2 className="text-[22px] font-medium leading-[1.1] tracking-[-0.03em] text-ink sm:text-[27px]">
                {featured ? featured.title : "Places added by local agents"}
              </h2>
              <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-soft sm:text-sm">
                <Icon name="pin" className="h-[17px] w-[17px]" />
                {featuredLocation}
              </p>
            </div>
            <Link
              href={featuredHref}
              aria-label={featured ? `Explore ${featured.title}` : "Explore listings"}
              className="flex h-[46px] w-[46px] flex-shrink-0 items-center justify-center rounded-full bg-accent text-accent-contrast transition-colors hover:bg-accent-hover sm:h-[58px] sm:w-[58px]"
            >
              <Icon name="diagonal" />
            </Link>
          </div>
          <span className="absolute bottom-10 right-7 z-10 hidden text-[15px] text-white [text-shadow:0_1px_5px_rgba(0,0,0,0.45)] md:block">
            Thoughtful spaces. Everyday living.
          </span>
        </div>

        <div className="flex items-start justify-between gap-3.5 pt-4 text-xs text-ink-soft sm:items-center sm:py-[21px] sm:text-[15px]">
          <p>For the way you want to live.</p>
          <a
            href="#homes"
            className={`${textActionClass} min-h-[20px] gap-2 text-xs sm:min-h-[42px] sm:gap-4 sm:text-[15px]`}
          >
            Explore the homes
            <Icon name="arrow" className="h-[18px] w-[18px] sm:h-6 sm:w-6" />
          </a>
        </div>
      </section>

      <section
        id="homes"
        aria-labelledby="homes-title"
        className={`${wrapClass} scroll-mt-24 pb-[68px] pt-[68px] lg:pb-[110px] lg:pt-[90px] xl:pt-[120px]`}
      >
        <div className="mb-7 flex items-end justify-between gap-8 lg:mb-9 lg:gap-[50px]">
          <div>
            <p className={eyebrowClass}>The shortlist</p>
            <h2 id="homes-title" className={heading2Class}>
              Find your next
              <br />
              &ldquo;this is the one.&rdquo;
            </h2>
          </div>
          <p className="max-w-[30ch] text-[17px] leading-[1.6] text-ink-soft lg:max-w-[330px] lg:pb-[5px] lg:text-[18px]">
            Different spaces. The same good feeling.
            <br />
            A few places we think you&apos;ll love.
          </p>
        </div>

        <header id="listings" className="flex scroll-mt-24 flex-col gap-5">
          <h2 className="font-display text-3xl leading-none text-ink sm:text-4xl">Listings</h2>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="search" className={labelClass}>
              Search
            </label>
            <input
              id="search"
              type="search"
              maxLength={200}
              placeholder="Title, address, or city"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              className={inputClass}
            />
          </div>
          <NearbyFilter value={nearby} onChange={updateNearby} />
        </header>

        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[264px_minmax(0,1fr)]">
          <aside className="lg:sticky lg:top-24">
            <div className="rounded-lg border border-line bg-surface">
              <button
                type="button"
                onClick={() => setFiltersOpen((current) => !current)}
                aria-expanded={filtersOpen}
                aria-controls="filter-options"
                className="flex w-full items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm font-medium text-ink transition-colors hover:bg-wash"
              >
                <span>Filters</span>
                <span className="text-xs font-normal text-ink-soft">
                  {filtersOpen ? "Hide" : "Show"}
                </span>
              </button>

              {filtersOpen && (
                <form
                  id="filter-options"
                  onSubmit={applyFilters}
                  className="flex flex-col gap-5 border-t border-line p-4"
                >
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="propertyType" className={labelClass}>
                      Property type
                    </label>
                    <select
                      id="propertyType"
                      value={draftFilters.propertyType}
                      onChange={(event) => updateDraft("propertyType", event.target.value)}
                      className={inputClass}
                    >
                      <option value="">All</option>
                      <option value="apartment">Apartment</option>
                      <option value="house">House</option>
                      <option value="land">Land</option>
                      <option value="office">Office</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="currency" className={labelClass}>
                      Currency
                    </label>
                    <select
                      id="currency"
                      value={draftFilters.currency}
                      onChange={(event) => updateDraft("currency", event.target.value)}
                      className={inputClass}
                    >
                      <option value="">All</option>
                      <option value="USD">USD</option>
                      <option value="VND">VND</option>
                      <option value="EUR">EUR</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <span className={labelClass}>Price</span>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex flex-col gap-1">
                        <label htmlFor="minPrice" className={hintClass}>
                          Min
                        </label>
                        <input
                          id="minPrice"
                          type="number"
                          min="0"
                          step="any"
                          value={draftFilters.minPrice}
                          onChange={(event) => updateDraft("minPrice", event.target.value)}
                          className={inputClass}
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label htmlFor="maxPrice" className={hintClass}>
                          Max
                        </label>
                        <input
                          id="maxPrice"
                          type="number"
                          min="0"
                          step="any"
                          value={draftFilters.maxPrice}
                          onChange={(event) => updateDraft("maxPrice", event.target.value)}
                          className={inputClass}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <span className={labelClass}>Area (m²)</span>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex flex-col gap-1">
                        <label htmlFor="minArea" className={hintClass}>
                          Min
                        </label>
                        <input
                          id="minArea"
                          type="number"
                          min="0"
                          step="any"
                          value={draftFilters.minArea}
                          onChange={(event) => updateDraft("minArea", event.target.value)}
                          className={inputClass}
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label htmlFor="maxArea" className={hintClass}>
                          Max
                        </label>
                        <input
                          id="maxArea"
                          type="number"
                          min="0"
                          step="any"
                          value={draftFilters.maxArea}
                          onChange={(event) => updateDraft("maxArea", event.target.value)}
                          className={inputClass}
                        />
                      </div>
                    </div>
                  </div>

                  {filterError && (
                    <p role="alert" className={alertErrorClass}>
                      {filterError}
                    </p>
                  )}

                  <div className="flex flex-col gap-2">
                    <button type="submit" className={`${buttonPrimary} w-full`}>
                      Apply Filters
                    </button>
                    <button type="button" onClick={clearFilters} className={`${buttonGhost} w-full`}>
                      Clear Filters
                    </button>
                  </div>
                </form>
              )}
            </div>
          </aside>

          <section aria-label="Listings" className="flex min-w-0 flex-col gap-6">
            {loading ? (
              <>
                <p role="status" className="sr-only">
                  Loading listings...
                </p>
                <ListingSkeletonGrid className="sm:grid-cols-2" />
              </>
            ) : error ? (
              <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-line bg-danger-soft p-5">
                <p className="text-sm text-danger">{error}</p>
                <button type="button" onClick={retry} className={buttonGhostSmall}>
                  Try again
                </button>
              </div>
            ) : listings && listings.length > 0 ? (
              <>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  {listings.map((listing) => (
                    <ListingCard key={listing.id} listing={listing} />
                  ))}
                </div>
                <nav
                  aria-label="Pagination"
                  className="flex items-center justify-center gap-4 border-t border-line pt-6 text-sm"
                >
                  <button
                    type="button"
                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                    disabled={loading || page === 1}
                    className={buttonGhostSmall}
                  >
                    Previous
                  </button>
                  <span className="text-ink-soft">Page {page}</span>
                  <button
                    type="button"
                    onClick={goToNextPage}
                    disabled={loading || !nextCursor}
                    className={buttonGhostSmall}
                  >
                    Next
                  </button>
                </nav>
              </>
            ) : (
              <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-line-strong bg-surface p-8">
                {hasActiveFilters ? (
                  <>
                    <p className="font-display text-2xl text-ink">No listings match these filters</p>
                    <p className="text-sm text-ink-soft">Widen the range or reset the filters.</p>
                    <button type="button" onClick={clearFilters} className={buttonGhostSmall}>
                      Clear Filters
                    </button>
                  </>
                ) : hasSearch ? (
                  <>
                    <p className="font-display text-2xl text-ink">No listings match your search</p>
                    <p className="text-sm text-ink-soft">Try a different title, address, or city.</p>
                    <button type="button" onClick={clearSearch} className={buttonGhostSmall}>
                      Clear search
                    </button>
                  </>
                ) : (
                  <>
                    <p className="font-display text-2xl text-ink">No listings yet</p>
                    <p className="text-sm text-ink-soft">
                      Published properties will appear here.
                    </p>
                  </>
                )}
              </div>
            )}
          </section>
        </div>
      </section>

      <section
        id="how-it-works"
        aria-labelledby="how-it-works-title"
        className="scroll-mt-24 bg-lilac py-[68px] lg:py-[86px] xl:py-[110px]"
      >
        <div
          className={`${wrapClass} grid items-start gap-10 lg:grid-cols-2 lg:gap-[60px] xl:gap-[100px]`}
        >
          <div className="lg:sticky lg:top-[124px]">
            <p className={eyebrowClass}>How it works</p>
            <h2 id="how-it-works-title" className={heading2Class}>
              List it yourself.
              <br />
              Find it yourself.
            </h2>
            <p className="my-[22px] max-w-[35ch] text-[17px] leading-[1.55] text-ink-soft lg:my-[25px] lg:max-w-[420px] lg:text-lg">
              Agents publish and manage their own properties. Visitors search, compare and
              contact them directly — no middleman.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Link href="/dashboard/listings/new" className={darkButtonClass}>
                List a property
                <Icon name="arrow" />
              </Link>
              <Link href="/register" className={outlineButtonClass}>
                Create an account
              </Link>
            </div>
            <div
              aria-hidden="true"
              className="mt-10 hidden max-w-[310px] text-[#9a8cda] dark:text-accent-soft-ink lg:block"
            >
              <svg
                viewBox="0 0 400 220"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.3}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-auto w-full"
              >
                <path d="m28 151 122-103 122 103M64 122v78h172v-78M150 48v152M86 142h37v36H86Zm86 0h37v36h-37Zm109-2 45-38 46 38m-78-28v88h61v-88M49 201h326" />
                <path
                  d="M120 29h62M150 10v37m-22-34 15 15m23-15-15 15"
                  className="stroke-accent"
                />
              </svg>
            </div>
          </div>

          <div>
            {HOW_IT_WORKS.map((group, groupIndex) => (
              <div key={group.audience} className={groupIndex > 0 ? "mt-10" : ""}>
                <p className="mb-1 text-[15px] font-medium uppercase tracking-[0.12em] text-ink-soft">
                  {group.audience}
                </p>
                <ol className="m-0 list-none p-0">
                  {group.steps.map((step, index) => (
                    <li
                      key={step.title}
                      className={`grid grid-cols-[38px_1fr] gap-4 border-b border-line py-6 lg:grid-cols-[46px_1fr] lg:gap-[19px] lg:py-[30px] ${
                        index === 0 ? "pt-0" : ""
                      } ${index === group.steps.length - 1 ? "border-b-0" : ""}`}
                    >
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-surface text-[15px] text-accent lg:h-[42px] lg:w-[42px] lg:text-[17px]">
                        {index + 1}
                      </span>
                      <div>
                        <h3 className="max-w-[25ch] text-2xl font-medium leading-[1.2] tracking-[-0.025em] text-ink lg:max-w-[370px] lg:text-[27px]">
                          {step.title}
                        </h3>
                        <p className="mt-3 max-w-[420px] text-[17px] leading-[1.65] text-ink-soft">
                          {step.text}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section
        id="faq"
        aria-labelledby="faq-title"
        className={`${wrapClass} scroll-mt-24 grid items-start gap-6 py-[68px] lg:grid-cols-[0.85fr_1.15fr] lg:gap-10 lg:py-[86px] xl:gap-[100px] xl:py-[110px]`}
      >
        <div className="lg:sticky lg:top-[124px]">
          <p className={eyebrowClass}>Before we begin</p>
          <h2 id="faq-title" className={heading2Class}>
            A little clarity
            <br />
            goes a long way.
          </h2>
          <p className="mt-[22px] text-[17px] leading-normal text-ink-soft lg:mt-[27px]">
            Something else on your mind?
            <br />
            <Link href="/contact" className={`${textActionClass} mt-2 text-ink`}>
              Let&apos;s talk about it
              <Icon name="arrow" />
            </Link>
          </p>
        </div>

        <div>
          {FAQ_ITEMS.map((item) => (
            <details key={item.question} className="group border-b border-line">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-[22px] text-lg font-medium leading-[1.35] text-ink transition-colors hover:text-accent lg:py-6 lg:text-xl [&::-webkit-details-marker]:hidden">
                {item.question}
                <Icon
                  name="chevron"
                  className="h-5 w-5 transition-transform group-open:rotate-180"
                />
              </summary>
              <div className="pb-6 pr-3 text-base leading-[1.65] text-ink-soft lg:pr-8 lg:text-[17px]">
                <p className="max-w-[55ch]">{item.answer}</p>
              </div>
            </details>
          ))}
        </div>
      </section>

      <section
        id="contact"
        aria-labelledby="contact-title"
        className="scroll-mt-24 bg-lilac-strong py-[65px] lg:pb-[100px] lg:pt-[94px]"
      >
        <div
          className={`${wrapClass} grid items-center gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-10 xl:gap-[100px]`}
        >
          <div className="lg:sticky lg:top-[122px] lg:self-start">
            <p className={eyebrowClass}>Get in touch</p>
            <h2
              id="contact-title"
              className="font-medium leading-[1.04] tracking-[-0.05em] text-ink text-[56px] lg:text-[clamp(44px,5.2vw,80px)]"
            >
              Found somewhere?
              <br />
              Start a conversation.
            </h2>
            <p className="mt-[22px] max-w-[34ch] text-[17px] leading-[1.55] text-ink-soft lg:mt-6 lg:max-w-[370px] lg:text-lg">
              Agents handle their own listings. Open any property to contact its agent directly,
              or reach the team for account and moderation help.
            </p>
            <div className="mt-9 hidden items-center gap-[15px] text-[15px] leading-[1.4] text-ink sm:flex">
              <Icon name="mail" className="h-[37px] w-[37px] stroke-[1.2]" />
              <span>
                Direct to the agent.
                <br />
                No middleman.
              </span>
            </div>
          </div>

          <div className="rounded-[20px] bg-surface p-5 sm:p-[34px]">
            <h3 className="text-[24px] font-medium leading-[1.2] tracking-[-0.025em] text-ink sm:text-[26px]">
              Two ways to get in touch.
            </h3>
            <div className="mt-6 flex flex-col gap-6">
              <div>
                <p className="text-[15px] font-medium text-ink">About a specific property</p>
                <p className="mt-1.5 text-[15px] leading-[1.6] text-ink-soft">
                  Every listing page shows its agent&apos;s email address. Open a property and
                  reach out directly.
                </p>
                <a href="#homes" className={`${textActionClass} mt-1 text-[15px]`}>
                  Browse listings
                  <Icon name="arrow" />
                </a>
              </div>
              <div className="border-t border-line pt-6">
                <p className="text-[15px] font-medium text-ink">
                  Account, publishing or moderation help
                </p>
                <p className="mt-1.5 text-[15px] leading-[1.6] text-ink-soft">
                  For sign-in issues, agent access, photo moderation or reporting a listing, use
                  the support contacts on our contact page.
                </p>
                <Link href="/contact" className={`${textActionClass} mt-1 text-[15px]`}>
                  Contact the team
                  <Icon name="diagonal" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
