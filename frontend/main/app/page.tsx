"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { FaqList } from "@/components/FaqList";
import { Icon } from "@/components/icons";
import { LiquidGlass } from "@/components/LiquidGlass";
import { ListingCard } from "@/components/ListingCard";
import { ListingSkeletonGrid } from "@/components/ListingSkeletonGrid";
import { NearbyFilter, type NearbyLocation } from "@/components/NearbyFilter";
import { ApiError, apiRequest } from "@/lib/api";
import { FEATURED_FAQS } from "@/lib/faq";
import { formatListingType, formatPrice } from "@/lib/format";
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
  "glass-button inline-flex min-h-[46px] items-center justify-center gap-4 rounded-full px-5 py-2.5 text-base font-medium text-ink hover:text-accent";
const darkButtonClass =
  "glass-action inline-flex min-h-[58px] items-center justify-center gap-6 rounded-full bg-ink px-6 py-4 text-[17px] font-medium leading-tight text-accent-contrast hover:bg-ink/85";

const HOW_IT_WORKS = [
  {
    audience: "For buyers and renters",
    steps: [
      {
        title: "Choose an area",
        text: "Search by city or street. If you’re already in a neighborhood you like, use your current location to see what’s nearby.",
      },
      {
        title: "Set a price range",
        text: "Choose a currency in Filters, then enter your budget. You can also filter by property type and size.",
      },
      {
        title: "Ask for a viewing",
        text: "Check the photos and address. If the listing includes an agent’s email, write to ask when you can visit.",
      },
    ],
  },
  {
    audience: "For agents",
    steps: [
      {
        title: "Request agent access",
        text: "Sign up and verify your email, then ask support for agent access.",
      },
      {
        title: "Save a draft",
        text: "Enter the asking price, address and property details. Save the draft to upload photos.",
      },
      {
        title: "Publish your listing",
        text: "Once the details are complete and at least one photo passes review, select Publish in your dashboard. You can edit or archive the listing later.",
      },
    ],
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
    : "Search by city or address";
  const featuredHref = featured ? `/listings/view?id=${featured.id}` : "#homes";

  return (
    <div>
      <section
        id="top"
        aria-labelledby="hero-title"
        className={`${wrapClass} scroll-mt-24 pb-10 pt-10 lg:pb-0 lg:pt-14`}
      >
        <div className="hero-intro mb-7 grid items-end gap-6 lg:mb-[38px] lg:grid-cols-[1fr_290px] lg:gap-10">
          <div>
            <p className={eyebrowClass}>
              <span
                aria-hidden="true"
                className="relative top-0.5 mr-2 inline-block h-3 w-3 rotate-45 border-l-2 border-t-2 border-accent"
              />
              Homes for sale and rent
            </p>
            <h1
              id="hero-title"
              className="font-medium text-ink text-[clamp(36px,11.5vw,72px)] leading-[1.01] tracking-[-0.06em] md:text-[clamp(64px,10vw,88px)] lg:text-[clamp(60px,7.2vw,112px)] lg:leading-[0.98] lg:tracking-[-0.062em]"
            >
              Where do you
              <br />
              want to live?
            </h1>
          </div>
          <div className="pb-1 lg:pb-[5px]">
            <p className="mb-[18px] text-[17px] leading-[1.5] text-ink-soft sm:text-[18px] lg:text-xl">
              Search by address or see what’s available near you.
            </p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <a href="#homes" className={`${textActionClass} text-accent`}>
                Browse listings
                <Icon name="arrow" />
              </a>
              <Link href="/dashboard/listings/new" className={outlineButtonClass}>
                List a property
              </Link>
            </div>
          </div>
        </div>

        <div className="hero-photo relative h-[415px] overflow-hidden rounded-[24px] bg-[#d0d7dc] sm:h-[450px] lg:h-[clamp(430px,43vw,670px)] lg:rounded-[32px]">
          <img
            src="/nookwell/hero.webp"
            width={1800}
            height={1194}
            alt="A modern home with an open courtyard, garden and floor-to-ceiling windows"
            fetchPriority="high"
            className="h-full w-full object-cover object-[53%_center] lg:object-[center_57%]"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 top-[65%] bg-linear-to-b from-transparent to-[#17212540]" />
          <div className="absolute bottom-3 left-3 z-10 isolate flex w-[calc(100%-24px)] items-center justify-between gap-3.5 rounded-[20px] p-4 sm:bottom-6 sm:left-6 sm:w-auto sm:max-w-[min(60%,36rem)] sm:gap-10 sm:rounded-[26px] sm:p-[21px]">
            <LiquidGlass />
            <div className="min-w-0 wrap-anywhere">
              <span className="mb-1.5 block text-xs text-ink sm:text-[13px]">
                {featured ? `Featured listing · ${formatListingType(featured.listingType)}` : "Property search"}
              </span>
              <h2 className="text-[22px] font-medium leading-[1.1] tracking-[-0.03em] text-ink sm:text-[27px]">
                {featured ? featured.title : "Browse listings"}
              </h2>
              <p className="mt-2 flex items-center gap-1.5 text-xs text-ink sm:text-sm">
                <Icon name="pin" className="size-[17px] shrink-0" />
                {featuredLocation}
              </p>
            </div>
            <Link
              href={featuredHref}
              aria-label={featured ? `View ${featured.title}` : "Browse listings"}
              className="glass-action flex size-[46px] shrink-0 items-center justify-center rounded-full bg-accent text-accent-contrast hover:bg-accent-hover sm:size-[58px]"
            >
              <Icon name="diagonal" />
            </Link>
          </div>
        </div>
      </section>

      <section
        id="homes"
        aria-labelledby="homes-title"
        className={`${wrapClass} scroll-mt-24 pb-[68px] pt-[68px] lg:pb-[110px] lg:pt-[90px] xl:pt-[120px]`}
      >
        <h2 id="homes-title" className={`${heading2Class} reveal mb-7 lg:mb-9`}>
          Property listings
        </h2>

        <header id="listings" className="glass-panel relative z-20 flex scroll-mt-24 flex-col gap-5 rounded-[24px] p-5 sm:p-7">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="search" className={labelClass}>
              Search by location or keyword
            </label>
            <input
              id="search"
              type="search"
              maxLength={200}
              placeholder="City, street or keyword"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              className={inputClass}
            />
          </div>
          <NearbyFilter value={nearby} onChange={updateNearby} />
        </header>

        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[264px_minmax(0,1fr)]">
          <aside className="lg:sticky lg:top-28">
            <div className="glass-panel rounded-[20px]">
              <button
                type="button"
                onClick={() => setFiltersOpen((current) => !current)}
                aria-expanded={filtersOpen}
                aria-controls="filter-options"
                className="flex w-full items-center justify-between gap-3 rounded-[20px] px-5 py-4 text-sm font-medium text-ink transition-colors hover:text-accent"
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
                      Apply filters
                    </button>
                    <button type="button" onClick={clearFilters} className={`${buttonGhost} w-full`}>
                      Clear filters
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
              <div role="alert" className={`${alertErrorClass} flex flex-col items-start gap-3`}>
                <p className="text-sm text-danger">{error}</p>
                <button type="button" onClick={retry} className={buttonGhostSmall}>
                  Try again
                </button>
              </div>
            ) : listings && listings.length > 0 ? (
              <>
                <div className="glass-stagger grid grid-cols-1 gap-5 sm:grid-cols-2">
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
              <div className="glass-panel flex flex-col items-start gap-3 rounded-[22px] p-5 sm:p-8">
                {hasActiveFilters ? (
                  <>
                    <p className="font-display text-2xl text-ink">No listings match these filters</p>
                    <p className="text-sm text-ink-soft">Try a wider price range or clear your filters.</p>
                    <button type="button" onClick={clearFilters} className={buttonGhostSmall}>
                      Clear filters
                    </button>
                  </>
                ) : hasSearch ? (
                  <>
                    <p className="font-display text-2xl text-ink">No listings match your search</p>
                    <p className="text-sm text-ink-soft">Try a different street, city or keyword.</p>
                    <button type="button" onClick={clearSearch} className={buttonGhostSmall}>
                      Clear search
                    </button>
                  </>
                ) : (
                  <>
                    <p className="font-display text-2xl text-ink">No listings yet</p>
                    <p className="text-sm text-ink-soft">
                      Check back later for new listings.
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
        className="scroll-mt-24 bg-lilac/55 py-[68px] lg:py-[86px] xl:py-[110px]"
      >
        <div
          className={`${wrapClass} grid items-start gap-10 lg:grid-cols-2 lg:gap-[60px] xl:gap-[100px]`}
        >
          <div className="lg:sticky lg:top-[124px]">
            <h2 id="how-it-works-title" className={heading2Class}>
              How it works
            </h2>
            <p className="my-[22px] max-w-[35ch] text-[17px] leading-[1.55] text-ink-soft lg:my-[25px] lg:max-w-[420px] lg:text-lg">
              Anyone can browse listings without an account. You’ll need agent access to post a property.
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
                      className={`reveal grid grid-cols-[38px_1fr] gap-4 border-b border-line py-6 lg:grid-cols-[46px_1fr] lg:gap-[19px] lg:py-[30px] ${
                        index === 0 ? "pt-0" : ""
                      } ${index === group.steps.length - 1 ? "border-b-0" : ""}`}
                    >
                      <span className="glass-panel flex size-9 items-center justify-center rounded-full text-[15px] text-accent lg:size-[42px] lg:text-[17px]">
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
          <h2 id="faq-title" className={heading2Class}>
            Common questions
          </h2>
          <Link href="/faq" className={`${textActionClass} mt-5 text-ink`}>
            View all FAQs
            <Icon name="arrow" />
          </Link>
        </div>

        <FaqList items={FEATURED_FAQS} />
      </section>

      <section
        id="contact"
        aria-labelledby="contact-title"
        className="scroll-mt-24 bg-lilac-strong/55 py-[65px] lg:pb-[100px] lg:pt-[94px]"
      >
        <div
          className={`${wrapClass} grid items-center gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-10 xl:gap-[100px]`}
        >
          <div className="lg:sticky lg:top-[122px] lg:self-start">
            <h2 id="contact-title" className={heading2Class}>
              Interested in a property?
            </h2>
            <p className="mt-5 max-w-[38ch] text-[17px] leading-[1.55] text-ink-soft lg:text-lg">
              Check the listing for the agent’s email. They can tell you what’s included in
              the price and when you can visit.
            </p>
            <a href="#homes" className={`${textActionClass} mt-5`}>
              Browse listings
              <Icon name="arrow" />
            </a>
          </div>

          <div className="glass-panel reveal rounded-[24px] p-5 sm:p-[34px]">
            <h3 className="text-[24px] font-medium leading-[1.2] tracking-[-0.025em] text-ink sm:text-[26px]">
              Account and listing support
            </h3>
            <p className="mt-3 text-base leading-relaxed text-ink-soft">
              Contact us if you can’t sign in, need agent access or want to report a listing.
              Include the listing link in your report.
            </p>
            <Link href="/contact" className={`${textActionClass} mt-4`}>
              Contact support
              <Icon name="diagonal" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
