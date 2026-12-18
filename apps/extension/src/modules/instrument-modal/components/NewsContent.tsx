import type { NewsArticle } from "@iol/api-contracts";
import { requestInstrumentNews } from "~/modules/market-data";
import { useInstrumentData } from "../hooks/useInstrumentData";
import { formatDateTime } from "../services/formatters";
import { ChevronDownIcon } from "./Icons";

export function NewsContent({ symbol }: { readonly symbol: string }) {
  const { state, retry } = useInstrumentData(symbol, requestInstrumentNews);

  if (state.status === "loading") {
    return (
      <div className="iol-skeleton" role="status">
        <span className="iol-visually-hidden">Cargando noticias…</span>
        <div className="iol-skeleton__block iol-skeleton__block--price" />
        <div className="iol-skeleton__block iol-skeleton__block--stats" />
        <div className="iol-skeleton__block iol-skeleton__block--line" />
      </div>
    );
  }

  if (state.status !== "loaded") {
    return (
      <div className="iol-state" role="alert">
        <p className="iol-state__title">No pudimos cargar las noticias de {symbol}</p>
        <button type="button" className="iol-button" onClick={retry}>Reintentar</button>
      </div>
    );
  }

  const { articles, isPartial, summary, isSummaryPending } = state.data;
  return (
    <section className="iol-news" aria-label="Resumen de noticias">
      {articles.length ? (
        <>
          <h3 className="iol-news__title">{summary ? "Resumen con IA" : "Extractos"} · Últimos 7 días</h3>
          {symbol === "SPY" && <p className="iol-muted">Incluye noticias del S&P 500, el índice que sigue SPY.</p>}
          {summary ? (
            <p className="iol-news__summary" role="status">{summary}</p>
          ) : (
            <>
              {isSummaryPending && <p className="iol-muted" role="status">Preparando el resumen con IA…</p>}
              <ol className="iol-news__excerpts">
                {articles.map((article) => <li key={article.url}>{article.excerpt}</li>)}
              </ol>
            </>
          )}
          <NewsSources articles={articles} />
        </>
      ) : (
        <div className="iol-state" role="status">
          <p className="iol-state__title">No encontramos noticias de {symbol}</p>
          <p className="iol-muted">No hay notas relacionadas en las fuentes consultadas de los últimos 7 días.</p>
        </div>
      )}
      {isPartial && (
        <p className="iol-muted" role="status">No pudimos consultar todos los medios. <button type="button" className="iol-retry" onClick={retry}>Reintentar</button></p>
      )}
    </section>
  );
}

const publisherInitials = new Map([
  ["Ámbito", "Á"], ["Infobae", "in"], ["La Nación", "LN"], ["iProfesional", "iP"],
]);

function NewsSources({ articles }: { readonly articles: readonly NewsArticle[] }) {
  const publishers = [...new Set(articles.map((article) => article.publisher))];
  return (
    <details className="iol-sources">
      <summary>
        <span className="iol-sources__stack" aria-hidden="true">
          {publishers.slice(0, 3).map((publisher) => (
            <span className="iol-sources__avatar" key={publisher} title={publisher}>
              {publisherInitials.get(publisher) ?? publisher.slice(0, 1)}
            </span>
          ))}
        </span>
        {publishers.length === 1 ? "1 fuente" : `${publishers.length} fuentes`}
        <ChevronDownIcon />
      </summary>
      <ol className="iol-sources__links">
        {articles.map((article) => (
          <li key={article.url}>
            <span className="iol-muted">{article.publisher} · <time dateTime={article.publishedAt}>{formatDateTime(article.publishedAt)}</time></span>
            <a href={article.url} target="_blank" rel="noopener noreferrer">
              {article.title}<span className="iol-visually-hidden"> (abre en otra pestaña)</span>
            </a>
          </li>
        ))}
      </ol>
    </details>
  );
}
