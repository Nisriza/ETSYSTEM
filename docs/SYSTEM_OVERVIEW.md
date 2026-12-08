# ETS Rider Predict System

**System name:** ETS Rider Predict System  
**Prepared by:** Nurnisriza Binti De Afendi (BI23110047)  
**Live system:** <https://etsystem-zeta.vercel.app>  
**Date:** 9 December 2026

## What the system does

ETS Rider Predict System is a web-based travel planning system for Malaysia's Electric Train Service (ETS). It helps passengers see how crowded a train is likely to be before they travel, plan around public holidays, save trips, and discover places near a station.

The interface is available in **English** and **Bahasa Malaysia**.

## How it works

1. **Sign in.** A passenger signs in with a normal account or with Google, or continues as a guest.
2. **Choose a journey.** The passenger selects an origin and destination station, checks that the route is available, and enters a travel date and time.
3. **Predict the crowd.** A machine-learning model (Random Forest) estimates the number of passengers per train for that route, date and time. The result is shown as a clear demand level: **Low**, **Medium**, **High** or **Very High**, together with travel advice.
4. **Consider public holidays.** The system reads Malaysian public holidays from **Google Calendar**. The calendar is **read-only**: holidays are imported for prediction and travel advice, and nothing is ever added to a user's personal calendar.
5. **Explore nearby places.** Under the prediction result, the AI Nearby Explorer uses **Gemini**. The passenger picks a district, station and category, then chats with Gemini about restaurants, attractions, night markets and other places **within 10 km** of the station.
6. **Support different roles.** Passengers save trips and give crowd feedback; operators prepare monthly reports; administrators manage users, stations, routes, holidays and the prediction model.

## Number of users

As of 9 December 2026, the system has **14 registered accounts**:

| Role | Accounts |
|---|---:|
| Admin | 2 |
| Operator | 3 |
| Passenger | 9 |
| **Total** | **14** |

## Screenshots

### 1. Public landing page

![ETS Rider Predict System landing page](screenshots/01-landing-page.jpeg)

### 2. Sign in with Google or a normal account

![Sign in screen with Google option](screenshots/02-login-google.jpeg)

### 3. Passenger dashboard

![Passenger dashboard and journey planner](screenshots/03-passenger-dashboard.jpeg)

### 4. Prediction result and crowd level

![Ridership prediction result with demand level](screenshots/04-prediction-result.jpeg)

### 5. AI Nearby Explorer powered by Gemini

![Gemini attraction chat showing places within 10 km of Ipoh](screenshots/05-ai-attraction-chat.jpeg)

## Notes

- Predictions are estimates; actual crowds can differ on the day.
- Google holiday sync needs `GOOGLE_CALENDAR_API_KEY` to be set on the server. Without it, the system continues to use the holiday records already stored in the database.
- Nearby places are limited to those with a known distance of **10 km or less** from the selected station.
