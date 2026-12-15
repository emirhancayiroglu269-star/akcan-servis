-- 018 GERİ DÖNÜŞ: kayıt dışı eski maliyet tetikleyicisini canlıdaki haliyle geri kurar.
-- Fonksiyon gövdesi baseline'dan (canlı pg_get_functiondef) birebir alınmıştır (15.12.2026 düzeltmesi:
-- önceki sürüm aynı mantığı farklı biçimde yazıyordu; parmak izi canlıyla tutmuyordu).
-- Yalnız 016 de geri alınıyorsa gerekir. Veri değiştirmez. Tekrar çalıştırılabilir.
CREATE OR REPLACE FUNCTION public.akcan_stok_maliyet_koru()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
    IF current_user = 'authenticated'
       AND public.akcan_rol() IS DISTINCT FROM 'yonetici'
    THEN
        IF TG_OP = 'INSERT' AND NEW.col = 'stok' THEN
            NEW.data := COALESCE(NEW.data, '{}'::jsonb) - 'alis';

        ELSIF TG_OP = 'UPDATE'
          AND (OLD.col = 'stok' OR NEW.col = 'stok') THEN

            IF OLD.col = 'stok' AND NEW.col = 'stok' THEN
                IF OLD.data ? 'alis' THEN
                    NEW.data := jsonb_set(
                        COALESCE(NEW.data, '{}'::jsonb),
                        '{alis}',
                        OLD.data->'alis',
                        true
                    );
                ELSE
                    NEW.data := COALESCE(NEW.data, '{}'::jsonb) - 'alis';
                END IF;
            ELSE
                NEW.data := COALESCE(NEW.data, '{}'::jsonb) - 'alis';
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$function$;
revoke all on function public.akcan_stok_maliyet_koru() from public, anon, authenticated, service_role;
drop trigger if exists docs_stok_maliyet_koru on public.docs;
CREATE TRIGGER docs_stok_maliyet_koru BEFORE INSERT OR UPDATE ON public.docs FOR EACH ROW EXECUTE FUNCTION akcan_stok_maliyet_koru();
