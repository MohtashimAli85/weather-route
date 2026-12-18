from django.conf import settings
from django.http import JsonResponse
from django.views.decorators.http import require_GET

from routing.client import RoutingError
from routing.geocode import search


@require_GET
def geocode_view(request):
    q = request.GET.get("q", "").strip()
    if len(q) < 3:
        return JsonResponse({"error": "q must be at least 3 characters"}, status=400)

    api_key = settings.ORS_API_KEY
    if not api_key:
        return JsonResponse({"error": "ORS_API_KEY is not configured"}, status=500)

    try:
        places = search(q, api_key=api_key)
    except RoutingError as error:
        return JsonResponse({"error": str(error)}, status=502)

    return JsonResponse({"results": [{"label": p.label, "lat": p.lat, "lon": p.lon} for p in places]})
