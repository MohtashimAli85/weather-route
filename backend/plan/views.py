import json

from django.conf import settings
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

from plan.validation import parse_plan_request
from plan.services import plan_routes
from routing.client import RoutingError
from weather.client import WeatherError


@csrf_exempt
@require_POST
def plan_view(request):
    try:
        data = json.loads(request.body)
    except ValueError:
        return JsonResponse({"error": "request body must be valid JSON"}, status=400)

    try:
        parsed = parse_plan_request(data)
    except ValueError as error:
        return JsonResponse({"error": str(error)}, status=400)

    api_key = settings.ORS_API_KEY
    if not api_key:
        return JsonResponse({"error": "ORS_API_KEY is not configured"}, status=500)

    try:
        result = plan_routes(parsed, api_key)
    except (RoutingError, WeatherError) as error:
        return JsonResponse({"error": str(error)}, status=502)

    return JsonResponse(result)
