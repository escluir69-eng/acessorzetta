import { createFileRoute } from "@tanstack/react-router";
import { requireUserId, unauthorized } from "@/server/auth";
import { isValidAgendaRange, parsePersonalAgendaInput, samePersonalAgendaRecord } from "@/server/agenda";

const COLLECTION_PATH = (userId: string) => `users/${userId}/personalAgenda`;
const MAX_PAGE_SIZE = 500;

export const Route = createFileRoute("/api/agenda/events")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const userId = await requireUserId(request);
        if (!userId) return unauthorized();

        const url = new URL(request.url);
        const from = url.searchParams.get("from");
        const to = url.searchParams.get("to");
        if (!isValidAgendaRange(from, to)) {
          return Response.json({ error: "Intervalo de datas inválido." }, { status: 400 });
        }

        const rawLimit = Number(url.searchParams.get("limit") ?? 200);
        const limit = Number.isInteger(rawLimit) ? Math.min(Math.max(rawLimit, 1), MAX_PAGE_SIZE) : 200;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin
          .from("firestore_docs")
          .select("path, data")
          .eq("user_id", userId)
          .like("path", `${COLLECTION_PATH(userId)}/%`)
          .order("path", { ascending: true })
          .limit(MAX_PAGE_SIZE);

        if (error) {
          console.error("[Agenda API] Falha ao listar eventos", { userId, code: error.code });
          return Response.json({ error: "Não foi possível carregar os eventos da Agenda." }, { status: 500 });
        }

        const events = (data ?? [])
          .filter((row) => {
            const suffix = row.path.slice(COLLECTION_PATH(userId).length + 1);
            return suffix.length > 0 && !suffix.includes("/");
          })
          .map((row) => ({
            id: row.path.slice(COLLECTION_PATH(userId).length + 1),
            ...(row.data as unknown as Record<string, unknown>),
          }))
          .filter((event) => {
            const date = typeof event["startDate"] === "string" ? event["startDate"] : "";
            return (!from || date >= from) && (!to || date <= to);
          })
          .slice(0, limit);

        return Response.json({ events, count: events.length, limit });
      },

      POST: async ({ request }) => {
        const userId = await requireUserId(request);
        if (!userId) return unauthorized();

        const body: unknown = await request.json().catch(() => null);
        const parsed = parsePersonalAgendaInput(body);
        if (!parsed.success) {
          return Response.json({ error: "Dados do evento inválidos.", details: parsed.error }, { status: 400 });
        }

        const record = parsed.data;
        const path = `${COLLECTION_PATH(userId)}/${record.id}`;
        const payload = {
          ...record,
          ownerId: userId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { error } = await supabaseAdmin.from("firestore_docs").insert({
          path,
          user_id: userId,
          data: payload,
        });

        if (error?.code === "23505") {
          const { data: existing, error: readError } = await supabaseAdmin
            .from("firestore_docs")
            .select("data")
            .eq("user_id", userId)
            .eq("path", path)
            .maybeSingle();

          if (readError) {
            console.error("[Agenda API] Falha ao conferir reenvio", { userId, code: readError.code });
            return Response.json({ error: "Não foi possível confirmar o evento existente." }, { status: 500 });
          }
          if (existing?.data && samePersonalAgendaRecord(existing.data as unknown as Record<string, unknown>, record)) {
            return Response.json({ event: existing.data, replayed: true }, { status: 200 });
          }
          return Response.json({ error: "Já existe um evento com este identificador e conteúdo diferente." }, { status: 409 });
        }

        if (error) {
          console.error("[Agenda API] Falha ao criar evento", { userId, code: error.code });
          return Response.json({ error: "Não foi possível salvar o evento." }, { status: 500 });
        }

        return Response.json({ event: payload, replayed: false }, { status: 201 });
      },
    },
  },
});
