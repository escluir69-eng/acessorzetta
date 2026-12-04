import { createFileRoute } from "@tanstack/react-router";
import { requireUserId, unauthorized } from "@/server/auth";
import { parsePersonalAgendaInput } from "@/server/agenda";

const eventPath = (userId: string, id: string) => `users/${userId}/personalAgenda/${id}`;
const validId = (id: string) => /^[A-Za-z0-9_-]{1,100}$/.test(id);

export const Route = createFileRoute("/api/agenda/events/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const userId = await requireUserId(request);
        if (!userId) return unauthorized();
        const id = params.id;
        if (!validId(id)) return Response.json({ error: "Identificador inválido." }, { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin
          .from("firestore_docs")
          .select("data")
          .eq("user_id", userId)
          .eq("path", eventPath(userId, id))
          .maybeSingle();
        if (error) {
          console.error("[Agenda API] Falha ao consultar evento", { userId, code: error.code });
          return Response.json({ error: "Não foi possível consultar o evento." }, { status: 500 });
        }
        if (!data?.data) return Response.json({ error: "Evento não encontrado." }, { status: 404 });
        return Response.json({ event: data.data });
      },

      PATCH: async ({ request, params }) => {
        const userId = await requireUserId(request);
        if (!userId) return unauthorized();
        const id = params.id;
        if (!validId(id)) return Response.json({ error: "Identificador inválido." }, { status: 400 });

        const body: unknown = await request.json().catch(() => null);
        const parsed = parsePersonalAgendaInput(body);
        if (!parsed.success || parsed.data.id !== id) {
          return Response.json({ error: "Dados inválidos ou identificador divergente." }, { status: 400 });
        }

        const expectedUpdatedAt = request.headers.get("if-match")?.replace(/^W\//, "").replace(/^"|"$/g, "");
        if (!expectedUpdatedAt) {
          return Response.json({ error: "Informe o ETag atual no cabeçalho If-Match para evitar sobrescrever alterações concorrentes." }, { status: 428 });
        }

        const path = eventPath(userId, id);
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: current, error: readError } = await supabaseAdmin
          .from("firestore_docs")
          .select("data")
          .eq("user_id", userId)
          .eq("path", path)
          .maybeSingle();

        if (readError) {
          console.error("[Agenda API] Falha ao consultar evento", { userId, code: readError.code });
          return Response.json({ error: "Não foi possível consultar o evento." }, { status: 500 });
        }
        if (!current?.data) return Response.json({ error: "Evento não encontrado." }, { status: 404 });

        const currentData = current.data as Record<string, unknown>;
        if (currentData["updatedAt"] !== expectedUpdatedAt) {
          return Response.json({ error: "O evento foi alterado em outro dispositivo. Atualize os dados antes de tentar novamente." }, { status: 409 });
        }

        const payload = {
          ...parsed.data,
          ownerId: userId,
          createdAt: currentData["createdAt"] ?? new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        const { data: updated, error: updateError } = await supabaseAdmin
          .from("firestore_docs")
          .update({ data: payload, updated_at: payload.updatedAt })
          .eq("user_id", userId)
          .eq("path", path)
          .filter("data->>updatedAt", "eq", expectedUpdatedAt)
          .select("path")
          .maybeSingle();

        if (updateError) {
          console.error("[Agenda API] Falha ao atualizar evento", { userId, code: updateError.code });
          return Response.json({ error: "Não foi possível atualizar o evento." }, { status: 500 });
        }
        if (!updated) return Response.json({ error: "O evento foi alterado ou removido. Atualize os dados." }, { status: 409 });

        return Response.json({ event: payload });
      },

      DELETE: async ({ request, params }) => {
        const userId = await requireUserId(request);
        if (!userId) return unauthorized();
        const id = params.id;
        if (!validId(id)) return Response.json({ error: "Identificador inválido." }, { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { error } = await supabaseAdmin
          .from("firestore_docs")
          .delete()
          .eq("user_id", userId)
          .eq("path", eventPath(userId, id));

        if (error) {
          console.error("[Agenda API] Falha ao excluir evento", { userId, code: error.code });
          return Response.json({ error: "Não foi possível excluir o evento." }, { status: 500 });
        }
        return new Response(null, { status: 204 });
      },
    },
  },
});
